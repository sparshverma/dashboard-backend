import shutil
import tempfile

import pytest
from fastapi.testclient import TestClient
from pathlib import Path


@pytest.fixture(autouse=True)
def isolated_model_dir(monkeypatch):
    """Give every test its own temporary MODEL_DIR so tests don't interfere."""
    tmp = tempfile.mkdtemp(prefix="ml_test_")
    monkeypatch.setenv("MODEL_DIR", tmp)

    import app.main as main_mod

    main_mod.MODEL_DIR = Path(tmp)
    main_mod.MODEL_DIR.mkdir(parents=True, exist_ok=True)
    main_mod.registry = main_mod.ModelRegistry()

    yield tmp
    shutil.rmtree(tmp, ignore_errors=True)


@pytest.fixture()
def client():
    from app.main import app

    return TestClient(app)


@pytest.fixture()
def trained_leads_model(client):
    """Train and promote a valid leads model, return the train response."""
    import numpy as np

    np.random.seed(42)
    n = 30
    X = np.random.rand(n, 4).tolist()
    y = [0.4 * row[0] + 0.3 * row[1] + 0.2 * row[2] + 0.1 * row[3] for row in X]

    res = client.post("/train", json={
        "tenantId": "test-tenant",
        "dataType": "leads",
        "features": X,
        "labels": y,
        "featureNames": ["feat_a", "feat_b", "feat_c", "feat_d"],
    })
    return res.json()


@pytest.fixture()
def trained_applicants_model(client):
    """Train and promote a valid applicants model, return the train response."""
    import numpy as np

    np.random.seed(99)
    n = 30
    X = np.random.rand(n, 3).tolist()
    y = [0.5 * row[0] + 0.3 * row[1] + 0.2 * row[2] for row in X]

    res = client.post("/train", json={
        "tenantId": "test-tenant",
        "dataType": "applicants",
        "features": X,
        "labels": y,
        "featureNames": ["stage", "rejected", "score"],
    })
    return res.json()
