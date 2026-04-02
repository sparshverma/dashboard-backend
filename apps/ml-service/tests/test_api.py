"""Tests for ML service API endpoints."""

import numpy as np


# ── Health ────────────────────────────────────────────────────────────

class TestHealth:
    def test_health_returns_ok(self, client):
        res = client.get("/health")
        assert res.status_code == 200
        body = res.json()
        assert body["status"] == "ok"
        assert "modelDir" in body


# ── Train ─────────────────────────────────────────────────────────────

class TestTrain:
    def test_train_accepts_good_data(self, client):
        np.random.seed(1)
        n = 30
        X = np.random.rand(n, 3).tolist()
        y = [0.6 * row[0] + 0.3 * row[1] + 0.1 * row[2] for row in X]

        res = client.post("/train", json={
            "tenantId": "t1",
            "dataType": "leads",
            "features": X,
            "labels": y,
            "featureNames": ["a", "b", "c"],
        })
        assert res.status_code == 200
        body = res.json()
        assert body["tenantId"] == "t1"
        assert body["dataType"] == "leads"
        assert body["accepted"] is True
        assert body["modelVersion"].startswith("v")
        assert body["r2Score"] > 0

    def test_train_rejects_too_few_samples(self, client):
        res = client.post("/train", json={
            "tenantId": "t1",
            "dataType": "leads",
            "features": [[1.0], [2.0]],
            "labels": [0.5, 0.6],
        })
        assert res.status_code == 400
        assert "5 training samples" in res.json()["detail"]

    def test_train_rejects_low_quality_model(self, client, monkeypatch):
        import app.main as m
        monkeypatch.setattr(m, "QUALITY_THRESHOLD", 0.99)

        np.random.seed(7)
        n = 20
        X = np.random.rand(n, 2).tolist()
        y = np.random.rand(n).tolist()  # random labels = low R²

        res = client.post("/train", json={
            "tenantId": "t1",
            "dataType": "leads",
            "features": X,
            "labels": y,
        })
        assert res.status_code == 200
        body = res.json()
        assert body["accepted"] is False
        assert body["modelVersion"] == "rejected"
        assert "below threshold" in body["message"]

    def test_train_missing_fields_returns_422(self, client):
        res = client.post("/train", json={"tenantId": "t1"})
        assert res.status_code == 422


# ── Score leads ───────────────────────────────────────────────────────

class TestScoreLeads:
    def test_score_leads_heuristic_without_model(self, client):
        res = client.post("/score/leads", json={"tenantId": "no-model-tenant"})
        assert res.status_code == 200
        body = res.json()
        assert body["modelVersion"] == "heuristic"
        assert len(body["top"]) == 5
        for item in body["top"]:
            assert "lead-" in item["id"]
            assert item["score"] > 0
            assert "Heuristic" in item["reason"]

    def test_score_leads_with_trained_model(self, client, trained_leads_model):
        assert trained_leads_model["accepted"] is True

        res = client.post("/score/leads", json={"tenantId": "test-tenant"})
        assert res.status_code == 200
        body = res.json()
        assert body["modelVersion"].startswith("v")
        assert body["modelVersion"] != "heuristic"
        assert len(body["top"]) == 5
        for item in body["top"]:
            assert "Key factors:" in item["reason"] or "Scored by" in item["reason"]


# ── Score applicants ──────────────────────────────────────────────────

class TestScoreApplicants:
    def test_score_applicants_heuristic_without_model(self, client):
        res = client.post("/score/applicants", json={"tenantId": "no-model-tenant"})
        assert res.status_code == 200
        body = res.json()
        assert body["modelVersion"] == "heuristic"
        assert len(body["top"]) == 5
        for item in body["top"]:
            assert "applicant-" in item["id"]

    def test_score_applicants_with_trained_model(self, client, trained_applicants_model):
        assert trained_applicants_model["accepted"] is True

        res = client.post("/score/applicants", json={"tenantId": "test-tenant"})
        assert res.status_code == 200
        body = res.json()
        assert body["modelVersion"].startswith("v")
        assert len(body["top"]) == 5


# ── Model info ────────────────────────────────────────────────────────

class TestModelInfo:
    def test_get_model_info_returns_null_when_none(self, client):
        res = client.get("/models/unknown-tenant/leads")
        assert res.status_code == 200
        assert res.json() is None

    def test_get_model_info_after_training(self, client, trained_leads_model):
        res = client.get("/models/test-tenant/leads")
        assert res.status_code == 200
        body = res.json()
        assert body["tenantId"] == "test-tenant"
        assert body["dataType"] == "leads"
        assert body["version"].startswith("v")
        assert body["r2Score"] > 0
        assert body["featureNames"] == ["feat_a", "feat_b", "feat_c", "feat_d"]


# ── Rollback ──────────────────────────────────────────────────────────

class TestRollback:
    def test_rollback_fails_with_no_previous_model(self, client, trained_leads_model):
        res = client.post("/models/test-tenant/leads/rollback")
        assert res.status_code == 404
        assert "No previous" in res.json()["detail"]

    def test_rollback_succeeds_with_two_versions(self, client):
        import time

        np.random.seed(10)
        n = 30
        X = np.random.rand(n, 3).tolist()
        y = [0.6 * row[0] + 0.3 * row[1] + 0.1 * row[2] for row in X]
        payload = {
            "tenantId": "rb-tenant",
            "dataType": "leads",
            "features": X,
            "labels": y,
            "featureNames": ["a", "b", "c"],
        }

        r1 = client.post("/train", json=payload).json()
        assert r1["accepted"] is True
        v1 = r1["modelVersion"]

        time.sleep(1.1)  # ensure different timestamp-based version

        r2 = client.post("/train", json=payload).json()
        assert r2["accepted"] is True
        v2 = r2["modelVersion"]
        assert v1 != v2

        rb = client.post("/models/rb-tenant/leads/rollback")
        assert rb.status_code == 200
        assert rb.json()["rolledBackTo"] == v1
