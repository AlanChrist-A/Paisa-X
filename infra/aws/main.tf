# WHAT: everything Paisa-X needs on AWS for one short, disposable cloud run.
# WHY: one command creates it, one command removes it, and nothing is clicked by hand.
# RUN: see infra/aws/README.md. Without image_tag only the free basics are made; with it, the server starts.
# CAREFUL: the server costs about $0.10 an hour. It terminates itself, and `terraform destroy` removes the rest.

terraform {                     # Terraform itself.
  required_version = ">= 1.10"  # The oldest version that works.
  required_providers {          # Plugins:
    aws = {                     # the one for AWS.
      source  = "hashicorp/aws" # Who publishes it.
      version = "~> 6.0"        # Any version 6.
    }
  }
}

variable "account_id" { # A value from outside.
  type        = string  # It is text.
  description = "The only AWS account this may touch. Set it in terraform.tfvars (git-ignored)."
}

variable "alert_email" { # A value from outside.
  type        = string   # It is text.
  description = "Who gets the budget emails. Set it in terraform.tfvars (git-ignored)."
}

variable "image_tag" { # A value from outside.
  type        = string # It is text.
  default     = ""     # Used if nothing is given.
  description = "Image to run. Empty means no server."
}

variable "max_minutes" { # A value from outside.
  type        = number   # It is a number.
  default     = 120      # CHANGE ME: the server terminates itself after this long, even if the run is stuck.
  description = "Hard time limit for the server."
}

locals {                # Short names used below.
  name   = "paisa-x"    # The start of every name.
  region = "ap-south-1" # Mumbai.
  # CAREFUL: GitHub's ID-based form for repos made after July 2026. IDs stop someone who reuses the name from getting in.
  github_repo = "AlanChrist-A@207295895/Paisa-X@1473125436"
}

provider "aws" {                         # How to reach AWS.
  region              = local.region     # Where everything is made.
  profile             = "paisa"          # Short-lived keys from `aws login --profile paisa`.
  allowed_account_ids = [var.account_id] # CAREFUL: refuses to run against any other account.
  default_tags {                         # Labels on everything.
    tags = { project = local.name }      # Lets billing show this project's cost.
  }
}

# --- 1. Budget first. Everything else waits for it. ---

resource "aws_budgets_budget" "monthly" { # One monthly budget.
  name         = "${local.name}-monthly"  # Its name.
  budget_type  = "COST"                   # Watch the cost.
  limit_amount = "5"                      # Five
  limit_unit   = "USD"                    # US dollars
  time_unit    = "MONTHLY"                # per month.

  cost_types {             # What counts as cost.
    include_credit = false # CAREFUL: count spend BEFORE credits, or the alerts stay silent until the credits run out.
    include_refund = false # Do not subtract refunds.
  }

  dynamic "notification" { # Emails at $1, $3 and $5, and when the month is forecast to pass $5.
    # Spent or forecast, and the percentage.
    for_each = [["ACTUAL", 20], ["ACTUAL", 60], ["ACTUAL", 100], ["FORECASTED", 100]]
    content {                                            # One email rule:
      notification_type          = notification.value[0] # spent or forecast,
      threshold                  = notification.value[1] # how much,
      threshold_type             = "PERCENTAGE"          # in percent,
      comparison_operator        = "GREATER_THAN"        # when it is higher,
      subscriber_email_addresses = [var.alert_email]     # and who gets the email.
    }
  }
}

# --- 2. Storage: the image, the results and the logs. ---

resource "aws_ecr_repository" "app" { # Private image storage.
  name                 = local.name   # Its name.
  image_tag_mutability = "IMMUTABLE"  # A tag always means the same image.
  force_delete         = true         # Lets destroy remove it with images inside.
  image_scanning_configuration {      # Look for flaws.
    scan_on_push = true               # Free check for known flaws.
  }
  depends_on = [aws_budgets_budget.monthly] # The budget must exist first.
}

resource "aws_s3_bucket" "results" {           # Parquet history and reports. AWS encrypts it by default; we also say so below.
  bucket_prefix = "${local.name}-results-"     # AWS adds random letters, because names are unique worldwide.
  force_destroy = true                         # CAREFUL: destroy deletes the results too, so download them first.
  depends_on    = [aws_budgets_budget.monthly] # The budget must exist first.
}

resource "aws_s3_bucket_server_side_encryption_configuration" "results" { # Encrypt the files.
  bucket = aws_s3_bucket.results.id                                       # In this bucket.
  rule {                                                                  # One rule:
    apply_server_side_encryption_by_default {                             # for every file,
      sse_algorithm = "AES256"                                            # with this method.
    }
  }
}

resource "aws_s3_bucket_public_access_block" "results" { # Nobody can make it public by mistake.
  bucket                  = aws_s3_bucket.results.id     # This bucket.
  block_public_acls       = true                         # No public permissions,
  block_public_policy     = true                         # no public rules,
  ignore_public_acls      = true                         # ignore old ones,
  restrict_public_buckets = true                         # and keep strangers out.
}

resource "aws_cloudwatch_log_group" "run" {        # Live output of the run.
  name              = "/${local.name}/run"         # Its name.
  retention_in_days = 7                            # Then it is deleted.
  depends_on        = [aws_budgets_budget.monthly] # The budget must exist first.
}

# --- 3. GitHub Actions login (OIDC): no AWS keys are stored in GitHub. ---

resource "aws_iam_openid_connect_provider" "github" {            # AWS trusts GitHub's identity tokens.
  url            = "https://token.actions.githubusercontent.com" # Who makes them.
  client_id_list = ["sts.amazonaws.com"]                         # Who they are for.
  depends_on     = [aws_budgets_budget.monthly]                  # The budget must exist first.
}

resource "aws_iam_role" "github_push" {                                      # The role GitHub may use.
  name = "${local.name}-github-push"                                         # Its name.
  assume_role_policy = jsonencode({                                          # Who may use it:
    Version = "2012-10-17"                                                   # The version of the rule language, not a date to change.
    Statement = [{                                                           # One rule:
      Effect    = "Allow"                                                    # allow
      Action    = "sts:AssumeRoleWithWebIdentity"                            # the login with a token
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn } # from GitHub,
      Condition = {                                                          # but only if
        # the token is made for AWS
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike   = { "token.actions.githubusercontent.com:sub" = "repo:${local.github_repo}:ref:refs/tags/cloud-*" } # Only this repo's cloud-* tags.
      }
    }]
  })
}

resource "aws_iam_role_policy" "github_push" {                                    # Push to this one repository, nothing else.
  role = aws_iam_role.github_push.id                                              # For the role above.
  policy = jsonencode({                                                           # What it may do:
    Version = "2012-10-17"                                                        # The version of the rule language.
    Statement = [                                                                 # Two rules:
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" }, # AWS allows only "*" here.
      {                                                                           # The second one:
        Effect = "Allow"                                                          # allow
        # reading and uploading images
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"]
        Resource = aws_ecr_repository.app.arn # in this place only.
      },
    ]
  })
}

# --- 4. Network: one public subnet with no way in. ---

resource "aws_vpc" "main" {                 # A private network.
  cidr_block = "10.0.0.0/24"                # Its 256 addresses.
  depends_on = [aws_budgets_budget.monthly] # The budget must exist first.
}

resource "aws_subnet" "public" { # A part of it.
  vpc_id     = aws_vpc.main.id   # In this network.
  cidr_block = "10.0.0.0/25"     # 128 addresses.
}

resource "aws_internet_gateway" "main" { # The way out. A NAT Gateway would bill by the hour.
  vpc_id = aws_vpc.main.id               # For this network.
}

resource "aws_route_table" "public" {         # The map for the traffic.
  vpc_id = aws_vpc.main.id                    # For this network.
  route {                                     # One way:
    cidr_block = "0.0.0.0/0"                  # everything outside
    gateway_id = aws_internet_gateway.main.id # goes through the gateway.
  }
}

resource "aws_route_table_association" "public" { # Use the map in the subnet.
  subnet_id      = aws_subnet.public.id           # This subnet.
  route_table_id = aws_route_table.public.id      # This map.
}

resource "aws_vpc_endpoint" "s3" {                     # Free private path to S3, which also carries the image layers.
  vpc_id          = aws_vpc.main.id                    # In this network.
  service_name    = "com.amazonaws.${local.region}.s3" # The storage service.
  route_table_ids = [aws_route_table.public.id]        # Added to this map.
}

resource "aws_security_group" "server" { # CAREFUL: no ingress block means nobody can connect in.
  name        = "${local.name}-server"   # Its name.
  description = "Outbound only"          # Shown in AWS.
  vpc_id      = aws_vpc.main.id          # In this network.
  egress {                               # What may go out:
    from_port   = 0                      # every port
    to_port     = 0                      # up to the last,
    protocol    = "-1"                   # every kind of traffic,
    cidr_blocks = ["0.0.0.0/0"]          # to everywhere.
  }
}

# --- 5. The server and its permissions. ---

resource "aws_iam_role" "server" {  # The role of the server.
  name = "${local.name}-server"     # Its name.
  assume_role_policy = jsonencode({ # Who may use it:
    Version = "2012-10-17"          # The version of the rule language.
    # AWS servers only.
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" } }]
  })
  depends_on = [aws_budgets_budget.monthly] # The budget must exist first.
}

resource "aws_iam_role_policy_attachment" "ssm" {                     # Admin access through Session Manager, so no SSH port or key.
  role       = aws_iam_role.server.name                               # For the server's role.
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore" # A ready-made rule from AWS.
}

resource "aws_iam_role_policy" "server" {                                         # Only this project's image, bucket and logs.
  role = aws_iam_role.server.id                                                   # For the server's role.
  policy = jsonencode({                                                           # What it may do:
    Version = "2012-10-17"                                                        # The version of the rule language.
    Statement = [                                                                 # Five rules:
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" }, # AWS allows only "*" here.
      # Download the image.
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"], Resource = aws_ecr_repository.app.arn },
      # Write and read result files.
      { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject"], Resource = "${aws_s3_bucket.results.arn}/*" },
      # List them.
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.results.arn },
      # Write logs.
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.run.arn}:*" },
    ]
  })
}

resource "aws_iam_instance_profile" "server" { # Hands the role to the server.
  name = "${local.name}-server"                # Its name.
  role = aws_iam_role.server.name              # The role above.
}

# Look something up instead of making it.
data "aws_ssm_parameter" "al2023" { # The newest Amazon Linux 2023 image.
  # Where AWS keeps the answer.
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "server" {                                                    # The server.
  count                                = var.image_tag == "" ? 0 : 1                  # No tag means no server.
  ami                                  = data.aws_ssm_parameter.al2023.insecure_value # The operating system.
  instance_type                        = "m7i-flex.large"                             # CHANGE ME: 2 CPUs, 8 GB. Allowed on the Free plan.
  subnet_id                            = aws_subnet.public.id                         # In this part of the network.
  associate_public_ip_address          = true                                         # Needed for outbound traffic without a NAT Gateway.
  vpc_security_group_ids               = [aws_security_group.server.id]               # The firewall above.
  iam_instance_profile                 = aws_iam_instance_profile.server.name         # The permissions above.
  instance_initiated_shutdown_behavior = "terminate"                                  # CAREFUL: shutdown means delete, so a finished run stops billing.

  user_data = templatefile("${path.module}/user_data.sh", {                   # The start-up script, with these values filled in:
    image       = "${aws_ecr_repository.app.repository_url}:${var.image_tag}" # the image,
    region      = local.region                                                # the region,
    bucket      = aws_s3_bucket.results.id                                    # the bucket,
    log_group   = aws_cloudwatch_log_group.run.name                           # the log,
    max_minutes = var.max_minutes                                             # and the time limit.
  })

  metadata_options {         # The server's information page.
    http_tokens = "required" # Blocks the common trick of stealing server credentials through a web request.
  }

  root_block_device {   # Its disk:
    volume_type = "gp3" # a normal SSD
    volume_size = 20    # with 20 GB,
    encrypted   = true  # encrypted.
  }

  tags = { Name = local.name } # The name shown in AWS.

  # The network and permissions must be ready before the start-up script runs.
  depends_on = [aws_route_table_association.public, aws_vpc_endpoint.s3, aws_iam_role_policy.server, aws_iam_role_policy_attachment.ssm]
}

output "bucket" {                  # Shown after the run:
  value = aws_s3_bucket.results.id # the bucket's name.
}

output "instance_id" {                   # Shown after the run:
  value = one(aws_instance.server[*].id) # the server's ID, if there is one.
}
