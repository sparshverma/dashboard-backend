import pytest
from app.operators.cleaners import StripHtmlOperator, NoiseFilteringOperator, MaskPiiOperator
from app.operators.trimmer import ContextMinimizationOperator
from app.operators.pipeline import DataCleaningPipeline

def test_strip_html_operator():
    op = StripHtmlOperator()
    assert op.process("<div>Hello <span>world</span>!</div>") == "Hello world !"
    assert op.process("Hello world! 😊🚀") == "Hello world!"
    assert op.process("Check out https://example.com/page?query=1&param=2 here.") == "Check out https://example.com/page here."

def test_noise_filtering_operator():
    op = NoiseFilteringOperator()
    text = "Message-ID: <12345@mail>\nMIME-Version: 1.0\n\nActual content here."
    assert op.process(text) == "Actual content here."
    text_pixel = "Hello [tracking-pixel: 12345] world."
    assert op.process(text_pixel) == "Hello  world."

def test_mask_pii_operator():
    op = MaskPiiOperator()
    assert op.process("Call me at 123-456-7890.") == "Call me at [REDACTED_PII]."
    assert op.process("Card: 1234-5678-9012-3456") == "Card: [REDACTED_PII]"
    assert op.process("Key: sk-1234567890abcdef1234567890abcdef") == "Key: [REDACTED_PII]"
    assert op.process("password: my-secret-pass") == "password: [REDACTED_PII]"

def test_context_minimization_operator():
    op = ContextMinimizationOperator(source="salesforce", category="lead")
    text = "Hi John,\n\nHope you are doing well.\n\nWe need to reschedule the demo.\n\nBest regards,\nJane\n--\nConfidentiality Notice: This message is confidential."
    res = op.process(text)
    assert "# [Domain: Salesforce]" in res
    assert "## [Context: Lead]" in res
    assert "We need to reschedule the demo." in res
    assert "Confidentiality Notice" not in res
    assert "Best regards" not in res

def test_pipeline():
    pipeline = DataCleaningPipeline(source="hubspot", category="deal")
    raw_text = "<div>Hi Team,</div><p>Hope this email finds you well.</p><p>The API key is sk-1234567890abcdef1234567890abcdef.</p><p>Regards,<br>Jane</p>"
    cleaned, embedding = pipeline.run(raw_text)
    assert "# [Domain: Hubspot]" in cleaned
    assert "## [Context: Deal]" in cleaned
    assert "[REDACTED_PII]" in cleaned
    assert "Hope this email finds you well" not in cleaned
    assert "Regards" not in cleaned
    assert len(embedding) == 384
