"""Tests for the feature engineering functions in train_pipeline.py."""

from app.train_pipeline import extract_applicant_features, extract_lead_features


class TestExtractLeadFeatures:
    def test_basic_lead(self):
        leads = [{"valueEstimate": 100_000, "status": "new", "score": 0.8}]
        X, y, names = extract_lead_features(leads)
        assert len(X) == 1
        assert len(y) == 1
        assert len(names) == 6
        assert X[0][0] == 1.0  # value / 100k
        assert X[0][1] == 1.0  # is_new
        assert X[0][5] == 1.0  # has_score
        assert y[0] == 0.8

    def test_lead_without_score(self):
        leads = [{"valueEstimate": 50000, "status": "won"}]
        X, y, _ = extract_lead_features(leads)
        assert X[0][5] == 0.0  # has_score = false
        assert y[0] == 0.9  # won fallback label

    def test_lead_contacted_status(self):
        leads = [{"valueEstimate": 0, "status": "contacted"}]
        X, y, _ = extract_lead_features(leads)
        assert X[0][1] == 0.0  # not new
        assert X[0][2] == 1.0  # is_contacted
        assert y[0] == 0.3  # default fallback

    def test_multiple_leads(self):
        leads = [
            {"valueEstimate": 200_000, "status": "qualified", "score": 0.7},
            {"valueEstimate": 0, "status": "new"},
            {"valueEstimate": 300_000, "status": "won", "score": 0.95},
        ]
        X, y, names = extract_lead_features(leads)
        assert len(X) == 3
        assert len(y) == 3
        assert names == ["value_estimate", "is_new", "is_contacted", "is_qualified", "is_won", "has_score"]

    def test_empty_leads(self):
        X, y, names = extract_lead_features([])
        assert X == []
        assert y == []
        assert len(names) == 6


class TestExtractApplicantFeatures:
    def test_basic_applicant(self):
        applicants = [{"stage": "interview", "score": 0.6}]
        X, y, names = extract_applicant_features(applicants)
        assert len(X) == 1
        assert len(names) == 4
        assert X[0][0] == 2.0 / 4.0  # interview = stage 2 / 4
        assert X[0][1] == 0.0  # not rejected
        assert X[0][2] == 1.0  # has_score
        assert X[0][3] == 0.6  # existing_score
        assert y[0] == 0.6

    def test_rejected_applicant(self):
        applicants = [{"stage": "rejected"}]
        X, y, _ = extract_applicant_features(applicants)
        assert X[0][0] == -1.0 / 4.0  # rejected = -1 / 4
        assert X[0][1] == 1.0  # is_rejected

    def test_applicant_without_score(self):
        applicants = [{"stage": "offer"}]
        X, y, _ = extract_applicant_features(applicants)
        assert X[0][2] == 0.0  # has_score = false
        assert X[0][3] == 0.0  # existing_score = 0
        assert y[0] == 3.0 / 4.0  # label = progress

    def test_hired_applicant(self):
        applicants = [{"stage": "hired", "score": 0.99}]
        X, y, _ = extract_applicant_features(applicants)
        assert X[0][0] == 1.0  # hired = 4/4
        assert y[0] == 0.99

    def test_empty_applicants(self):
        X, y, names = extract_applicant_features([])
        assert X == []
        assert y == []
        assert len(names) == 4
