# WHAT: everything Paisa-X needs on AWS for one short, disposable cloud run.
# WHY: one command creates it, one command removes it, and nothing is clicked by hand.
# RUN: see infra/aws/README.md. Without image_tag only the free basics are made; with it, the server starts.
# CAREFUL: the server costs about $0.10 an hour. It terminates itself, and `terraform destroy` removes the rest.

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}

variable "account_id" {
  type        = string
  description = "The only AWS account this may touch. Set it in terraform.tfvars (git-ignored)."
}

variable "alert_email" {
  type        = string
  description = "Who gets the budget emails. Set it in terraform.tfvars (git-ignored)."
}

variable "image_tag" {
  type        = string
  default     = ""
  description = "Image to run. Empty means no server."
}

variable "max_minutes" {
  type        = number
  default     = 120 # CHANGE ME: the server terminates itself after this long, even if the run is stuck.
  description = "Hard time limit for the server."
}

locals {
  name   = "paisa-x"
  region = "ap-south-1" # Mumbai.
  # CAREFUL: GitHub's ID-based form for repos made after July 2026. IDs stop someone who reuses the name from getting in.
  github_repo = "AlanChrist-A@207295895/Paisa-X@1473125436"
}

provider "aws" {
  region              = local.region
  profile             = "paisa"          # Short-lived keys from `aws login --profile paisa`.
  allowed_account_ids = [var.account_id] # CAREFUL: refuses to run against any other account.
  default_tags {
    tags = { project = local.name } # Lets billing show this project's cost.
  }
}

# --- 1. Budget first. Everything else waits for it. ---

resource "aws_budgets_budget" "monthly" {
  name         = "${local.name}-monthly"
  budget_type  = "COST"
  limit_amount = "5"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  cost_types {
    include_credit = false # CAREFUL: count spend BEFORE credits, or the alerts stay silent until the credits run out.
    include_refund = false
  }

  dynamic "notification" { # Emails at $1, $3 and $5, and when the month is forecast to pass $5.
    for_each = [["ACTUAL", 20], ["ACTUAL", 60], ["ACTUAL", 100], ["FORECASTED", 100]]
    content {
      notification_type          = notification.value[0]
      threshold                  = notification.value[1]
      threshold_type             = "PERCENTAGE"
      comparison_operator        = "GREATER_THAN"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}

# --- 2. Storage: the image, the results and the logs. ---

resource "aws_ecr_repository" "app" { # Private image storage.
  name                 = local.name
  image_tag_mutability = "IMMUTABLE" # A tag always means the same image.
  force_delete         = true        # Lets destroy remove it with images inside.
  image_scanning_configuration {
    scan_on_push = true # Free check for known flaws.
  }
  depends_on = [aws_budgets_budget.monthly]
}

resource "aws_s3_bucket" "results" { # Parquet history and reports. AWS encrypts it by default; we also say so below.
  bucket_prefix = "${local.name}-results-"
  force_destroy = true # CAREFUL: destroy deletes the results too, so download them first.
  depends_on    = [aws_budgets_budget.monthly]
}

resource "aws_s3_bucket_server_side_encryption_configuration" "results" {
  bucket = aws_s3_bucket.results.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "results" { # Nobody can make it public by mistake.
  bucket                  = aws_s3_bucket.results.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_cloudwatch_log_group" "run" { # Live output of the run.
  name              = "/${local.name}/run"
  retention_in_days = 7
  depends_on        = [aws_budgets_budget.monthly]
}

# --- 3. GitHub Actions login (OIDC): no AWS keys are stored in GitHub. ---

resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
  depends_on     = [aws_budgets_budget.monthly]
}

resource "aws_iam_role" "github_push" {
  name = "${local.name}-github-push"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRoleWithWebIdentity"
      Principal = { Federated = aws_iam_openid_connect_provider.github.arn }
      Condition = {
        StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com" }
        StringLike   = { "token.actions.githubusercontent.com:sub" = "repo:${local.github_repo}:ref:refs/tags/cloud-*" } # Only this repo's cloud-* tags.
      }
    }]
  })
}

resource "aws_iam_role_policy" "github_push" { # Push to this one repository, nothing else.
  role = aws_iam_role.github_push.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" }, # AWS allows only "*" here.
      {
        Effect   = "Allow"
        Action   = ["ecr:BatchCheckLayerAvailability", "ecr:BatchGetImage", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage"]
        Resource = aws_ecr_repository.app.arn
      },
    ]
  })
}

# --- 4. Network: one public subnet with no way in. ---

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/24"
  depends_on = [aws_budgets_budget.monthly]
}

resource "aws_subnet" "public" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.0.0/25"
}

resource "aws_internet_gateway" "main" { # The way out. A NAT Gateway would bill by the hour.
  vpc_id = aws_vpc.main.id
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

resource "aws_vpc_endpoint" "s3" { # Free private path to S3, which also carries the image layers.
  vpc_id          = aws_vpc.main.id
  service_name    = "com.amazonaws.${local.region}.s3"
  route_table_ids = [aws_route_table.public.id]
}

resource "aws_security_group" "server" { # CAREFUL: no ingress block means nobody can connect in.
  name        = "${local.name}-server"
  description = "Outbound only"
  vpc_id      = aws_vpc.main.id
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}

# --- 5. The server and its permissions. ---

resource "aws_iam_role" "server" {
  name = "${local.name}-server"
  assume_role_policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "ec2.amazonaws.com" } }]
  })
  depends_on = [aws_budgets_budget.monthly]
}

resource "aws_iam_role_policy_attachment" "ssm" { # Admin access through Session Manager, so no SSH port or key.
  role       = aws_iam_role.server.name
  policy_arn = "arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"
}

resource "aws_iam_role_policy" "server" { # Only this project's image, bucket and logs.
  role = aws_iam_role.server.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      { Effect = "Allow", Action = "ecr:GetAuthorizationToken", Resource = "*" }, # AWS allows only "*" here.
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"], Resource = aws_ecr_repository.app.arn },
      { Effect = "Allow", Action = ["s3:PutObject", "s3:GetObject"], Resource = "${aws_s3_bucket.results.arn}/*" },
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.results.arn },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.run.arn}:*" },
    ]
  })
}

resource "aws_iam_instance_profile" "server" { # Hands the role to the server.
  name = "${local.name}-server"
  role = aws_iam_role.server.name
}

data "aws_ssm_parameter" "al2023" { # The newest Amazon Linux 2023 image.
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}

resource "aws_instance" "server" {
  count                                = var.image_tag == "" ? 0 : 1
  ami                                  = data.aws_ssm_parameter.al2023.insecure_value
  instance_type                        = "m7i-flex.large" # CHANGE ME: 2 CPUs, 8 GB. Allowed on the Free plan.
  subnet_id                            = aws_subnet.public.id
  associate_public_ip_address          = true # Needed for outbound traffic without a NAT Gateway.
  vpc_security_group_ids               = [aws_security_group.server.id]
  iam_instance_profile                 = aws_iam_instance_profile.server.name
  instance_initiated_shutdown_behavior = "terminate" # CAREFUL: shutdown means delete, so a finished run stops billing.

  user_data = templatefile("${path.module}/user_data.sh", {
    image       = "${aws_ecr_repository.app.repository_url}:${var.image_tag}"
    region      = local.region
    bucket      = aws_s3_bucket.results.id
    log_group   = aws_cloudwatch_log_group.run.name
    max_minutes = var.max_minutes
  })

  metadata_options {
    http_tokens = "required" # Blocks the common trick of stealing server credentials through a web request.
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
  }

  tags = { Name = local.name }

  # The network and permissions must be ready before the start-up script runs.
  depends_on = [aws_route_table_association.public, aws_vpc_endpoint.s3, aws_iam_role_policy.server, aws_iam_role_policy_attachment.ssm]
}

output "bucket" {
  value = aws_s3_bucket.results.id
}

output "instance_id" {
  value = one(aws_instance.server[*].id)
}
