"""
Feature Engineering & Training Pipeline for Sales Leads and Applicants.

Usage (CLI):
    python -m app.train_pipeline --tenant-id demo-tenant --data-type leads --api-url http://localhost:4000
    python -m app.train_pipeline --tenant-id demo-tenant --data-type applicants --api-url http://localhost:4000

Extracts features from the API, engineers training data,
trains a model via the ML service /train endpoint, and reports results.
"""

import argparse
import sys
from typing import Any

import numpy as np
import requests


def extract_lead_features(leads: list[dict[str, Any]]) -> tuple[list[list[float]], list[float], list[str]]:
    """Engineer features from raw sales lead data."""
    feature_names = ["value_estimate", "is_new", "is_contacted", "is_qualified", "is_won", "has_score"]
    X: list[list[float]] = []
    y: list[float] = []
    for lead in leads:
        value = float(lead.get("valueEstimate", 0))
        status = lead.get("status", "new")
        score = lead.get("score")
        features = [
            value / 100_000,
            1.0 if status == "new" else 0.0,
            1.0 if status == "contacted" else 0.0,
            1.0 if status == "qualified" else 0.0,
            1.0 if status == "won" else 0.0,
            1.0 if score is not None else 0.0,
        ]
        label = float(score) if score is not None else (0.9 if status == "won" else 0.3)
        X.append(features)
        y.append(label)
    return X, y, feature_names


def extract_applicant_features(applicants: list[dict[str, Any]]) -> tuple[list[list[float]], list[float], list[str]]:
    """Engineer features from raw applicant data."""
    stage_order = {"applied": 0, "screening": 1, "interview": 2, "offer": 3, "hired": 4, "rejected": -1}
    feature_names = ["stage_progress", "is_rejected", "has_score", "existing_score"]
    X: list[list[float]] = []
    y: list[float] = []
    for a in applicants:
        stage = a.get("stage", "applied")
        score = a.get("score")
        progress = stage_order.get(stage, 0) / 4.0
        features = [
            progress,
            1.0 if stage == "rejected" else 0.0,
            1.0 if score is not None else 0.0,
            float(score) if score is not None else 0.0,
        ]
        label = float(score) if score is not None else progress
        X.append(features)
        y.append(label)
    return X, y, feature_names


def run_pipeline(tenant_id: str, data_type: str, api_url: str, ml_url: str) -> dict:
    """Full pipeline: extract -> engineer -> train -> report."""
    if data_type == "leads":
        endpoint = f"{api_url}/sales/top"
    else:
        endpoint = f"{api_url}/hiring/top"

    print(f"[pipeline] Fetching {data_type} from {endpoint}...")
    try:
        res = requests.get(endpoint, headers={"x-tenant-id": tenant_id}, timeout=15)
        res.raise_for_status()
        raw_data = res.json()
    except Exception as e:
        print(f"[pipeline] WARNING: Could not fetch from API ({e}). Using synthetic data.")
        np.random.seed(42)
        n = 50
        if data_type == "leads":
            raw_data = [
                {
                    "valueEstimate": float(np.random.uniform(1000, 500000)),
                    "status": str(np.random.choice(["new", "contacted", "qualified", "won", "lost"])),
                    "score": float(np.random.uniform(0.1, 1.0)) if np.random.random() > 0.3 else None,
                }
                for _ in range(n)
            ]
        else:
            raw_data = [
                {
                    "stage": str(np.random.choice(["applied", "screening", "interview", "offer", "hired", "rejected"])),
                    "score": float(np.random.uniform(0.1, 1.0)) if np.random.random() > 0.3 else None,
                }
                for _ in range(n)
            ]

    if not isinstance(raw_data, list):
        raw_data = [raw_data]

    print(f"[pipeline] Engineering features for {len(raw_data)} {data_type}...")
    if data_type == "leads":
        X, y, feature_names = extract_lead_features(raw_data)
    else:
        X, y, feature_names = extract_applicant_features(raw_data)

    if len(X) < 5:
        return {"error": f"Not enough data ({len(X)} samples). Need at least 5."}

    print(f"[pipeline] Training model via {ml_url}/train...")
    train_res = requests.post(
        f"{ml_url}/train",
        json={
            "tenantId": tenant_id,
            "dataType": data_type,
            "features": X,
            "labels": y,
            "featureNames": feature_names,
        },
        timeout=60,
    )
    train_res.raise_for_status()
    result = train_res.json()
    print(f"[pipeline] Result: {result}")
    return result


def main():
    parser = argparse.ArgumentParser(description="Train ML models for dashboard scoring")
    parser.add_argument("--tenant-id", required=True, help="Tenant ID")
    parser.add_argument("--data-type", required=True, choices=["leads", "applicants"])
    parser.add_argument("--api-url", default="http://localhost:4000", help="Backend API URL")
    parser.add_argument("--ml-url", default="http://localhost:8000", help="ML service URL")
    args = parser.parse_args()

    result = run_pipeline(args.tenant_id, args.data_type, args.api_url, args.ml_url)
    if "error" in result:
        print(f"[pipeline] ERROR: {result['error']}")
        sys.exit(1)
    if not result.get("accepted", False):
        print("[pipeline] Model did not meet quality threshold.")
        sys.exit(2)
    print("[pipeline] Model trained and promoted successfully.")


if __name__ == "__main__":
    main()
