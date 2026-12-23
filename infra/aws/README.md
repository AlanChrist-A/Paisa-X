# Short AWS run

One disposable server runs the chaos drills, live traffic and the money audit, saves everything to S3, then deletes itself.

**Cost:** about $0.10 an hour, 2 hours at most. **You need:** the AWS CLI, Terraform, and an AWS account with MFA on.

Create `infra/aws/terraform.tfvars` (git-ignored):

```
account_id  = "123456789012"
alert_email = "you@example.com"
```

Then, from `infra/aws`:

| Step | Command |
|---|---|
| 1. Sign in (temporary keys) | `aws login --profile paisa` |
| 2. Create the budget, storage, network and roles | `terraform init`, then `terraform apply` |
| 3. Build and push the image (GitHub Actions) | `git tag cloud-1`, then `git push origin cloud-1` |
| 4. Start the server | `terraform apply -var image_tag=cloud-1` |
| 5. Watch it | `aws logs tail /paisa-x/run --follow --profile paisa` |
| 6. Download the results | `aws s3 cp --recursive s3://<bucket> ../../data/aws --profile paisa` |
| 7. Remove everything | `terraform destroy` |

**To keep the budget alert** (it watches the whole account), run `terraform state rm aws_budgets_budget.monthly` before step 7. Before the next run, take it back with `terraform import aws_budgets_budget.monthly <account_id>:paisa-x-monthly`.
