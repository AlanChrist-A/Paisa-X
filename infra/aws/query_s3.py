"""
WHAT: reads the Parquet history straight from S3 with DuckDB and prints success rate per gateway.
WHY: proves the saved history is usable without the server or a database.
RUN: python infra/aws/query_s3.py s3://bucket/run/data ap-south-1
"""

import sys  # Command-line arguments.

import duckdb  # SQL engine.

data, region = sys.argv[1:]  # Where the files are.
con = duckdb.connect()  # An empty database in memory.
con.execute("INSTALL httpfs; LOAD httpfs; INSTALL aws; LOAD aws")  # DuckDB add-ons for S3 and AWS login.
con.execute(f"CREATE SECRET (TYPE s3, PROVIDER credential_chain, REGION '{region}')")  # Uses the server's role, so no keys.
print("events in bronze:", con.execute(f"SELECT count(*) FROM read_parquet('{data}/bronze/**/*.parquet')").fetchall()[0][0])  # fetchall: a half-read result would block the next query.
print(con.sql(f"SELECT * FROM read_parquet('{data}/gold/gold_success.parquet')"))  # Read the finished table and show it.
