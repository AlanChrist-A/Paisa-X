# Decision 0013: One short AWS run instead of always-on hosting

**Decision:** Paisa-X ran once on AWS (Mumbai) on a single server that tested itself, saved its results to S3 and deleted itself. Nothing is left running. How to repeat it: [infra/aws](../../infra/aws/README.md).

## What happened on 22 December 2026

One `m7i-flex.large` server (2 CPUs, 8 GB) started at 16:43 UTC and saved its last file at 16:58, about 15 minutes later.

| Check | Result |
|---|---|
| All 5 chaos drills | Passed in 4.9 minutes (17.6 on the laptop) |
| Load test ([report](../results/load-report-aws.md)) | Fine up to 60 payments per second, degraded at 80. The [laptop](../results/load-report.md) was fine up to 20 |
| Money audit after the load test | 8,896 payments, 0 unresolved, 0 violations |
| History in S3 | 73,102 events, read back with DuckDB without any server or database |

**One step failed.** The script that reads S3 crashed on the server, because it started a second query before reading all of the first. The fixed script was later run from the laptop on the same S3 files, and it works. It has not been run again on a server.

## What it cost

This is calculated from list prices. The AWS bill still showed $0.00 a day later, and bills can lag.

| Item | Price | For 15 minutes |
|---|---|---|
| Server | $0.10075 per hour | $0.025 |
| Public IPv4 address | $0.005 per hour | $0.001 |
| 20 GB disk | about $0.09 per GB per month | under $0.001 |
| **Total** | | **about $0.03** |

The stored image (232 MB) and results (20 MB) would have cost about $0.02 per month. Everything except the budget alert was deleted with Terraform on 23 December 2026, after the results were copied off AWS.

## Choices

| Choice | Why | Trade-off |
|---|---|---|
| One disposable server with everything in Docker | The goal was proof that it runs, not hosting | No high availability |
| No NAT Gateway | It bills every hour. A public subnet with no inbound rule gives the same "nobody can connect in" | The server has a public address, so the security group matters |
| No MSK (managed Kafka) | One Kafka container is enough for one server | We do not show experience with running MSK |
| No EKS (managed Kubernetes) | It bills for the control plane, and there is only one server to manage | Scaling out would need new work |
| The server deletes itself | A forgotten server is the usual cause of a surprise bill. A timer ends it after 2 hours, even if the run is stuck | The results must be in S3 before it stops |

## Security

- **No way in:** no inbound rule, no SSH port, no SSH key. Admin access would go through AWS Session Manager.
- **No stored keys:** GitHub logs in with OIDC (a short-lived login), only from this repository's `cloud-*` tags, and can only push one image.
- **Small permissions:** the server can use only this project's image, bucket and log group, plus Session Manager.
- **Private data:** the bucket blocks public access, and the bucket and disk are encrypted.
- **Spending:** a $5 budget sends emails at $1, $3 and $5. It only warns. The timer is what stops the server.

## Known limits

- One run, one server size. The load numbers are a single measurement.
- The load generator, simulator and database shared the server with the API, so this is not the API's own limit.
