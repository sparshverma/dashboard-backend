import re
import unicodedata
from bs4 import BeautifulSoup
from .base import Operator

class StripHtmlOperator(Operator):
    """
    Operator to strip HTML tags, clean up excess whitespace,
    remove URL query parameter bloat, and strip emojis.
    """
    def __init__(self):
        # Match URL query parameters, preserving the base URL
        self.url_query_pattern = re.compile(r"(https?://\S+?)(\?\S+)")

    def process(self, text: str) -> str:
        if not text:
            return ""
        
        # 1. Clean HTML tags using BeautifulSoup, preserving block breaks as newlines
        try:
            soup = BeautifulSoup(text, "html.parser")
            # Pre-convert block-level elements to newlines
            for tag_name in ["p", "div", "br", "li", "tr", "h1", "h2", "h3", "h4", "h5", "h6"]:
                for tag in soup.find_all(tag_name):
                    if tag_name == "br":
                        tag.replace_with("\n")
                    else:
                        tag.insert_after("\n")
            cleaned = soup.get_text(separator=" ")
        except Exception:
            # Fallback if parser fails
            cleaned = re.sub(r"<[^>]*>", "\n", text)

        # 2. Strip URL query parameters (leaves base URL clean)
        cleaned = self.url_query_pattern.sub(r"\1", cleaned)

        # 3. Strip emojis using Unicode category check
        cleaned = "".join(c for c in cleaned if unicodedata.category(c) != "So")

        # 4. Collapse multiple horizontal whitespaces (preserving newlines) and trim
        cleaned = re.sub(r"[ \t]+", " ", cleaned)
        return cleaned.strip()


class NoiseFilteringOperator(Operator):
    """
    Operator to remove system tracking pixels, automated routing logs,
    and machine-generated email server header noise.
    """
    def __init__(self):
        self.noise_patterns = [
            # Tracking pixels / web beacons
            re.compile(r"<img[^>]*src=[^>]*pixel[^>]*>", re.IGNORECASE),
            re.compile(r"\[tracking-pixel:\s*\S+\]", re.IGNORECASE),
            # Common mail routing headers
            re.compile(r"^(Received|Message-ID|MIME-Version|X-Sender|X-Receiver|X-Mailer|Thread-Topic|Thread-Index|Delivered-To|Feedback-ID|List-Unsubscribe):.*$", re.IGNORECASE | re.MULTILINE),
            # Automated message alerts
            re.compile(r"(This is an automated message|Please do not reply directly to this email|Automated Notification:)", re.IGNORECASE),
        ]

    def process(self, text: str) -> str:
        if not text:
            return ""
        
        cleaned = text
        for pattern in self.noise_patterns:
            cleaned = pattern.sub("", cleaned)
            
        # Clean up empty lines created by header removal
        cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
        return cleaned.strip()


class MaskPiiOperator(Operator):
    """
    Operator to detect and mask credentials, phone numbers,
    credit cards, and API keys with a standardized placeholder [REDACTED_PII].
    """
    def __init__(self):
        self.pii_rules = [
            # Credit Card numbers (13 to 16 digits)
            (re.compile(r"\b(?:\d[ -]*?){13,16}\b"), "[REDACTED_PII]"),
            # API Keys / Authentication tokens (sk_..., gsk_..., etc.)
            (re.compile(r"\b(?:sk-[a-zA-Z0-9]{32,48}|gsk_[a-zA-Z0-9]{32,48}|AIzaSy[a-zA-Z0-9-_]{33})\b"), "[REDACTED_PII]"),
            # Phone numbers (common formats: +1-234-567-8900, (123) 456-7890)
            (re.compile(r"\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b"), "[REDACTED_PII]"),
            # Inline passwords/credentials
            (re.compile(r"\b(password|pwd|pass|secret|apiKey)\s*[:=]\s*\S+\b", re.IGNORECASE), r"\1: [REDACTED_PII]"),
        ]

    def process(self, text: str) -> str:
        if not text:
            return ""
        
        cleaned = text
        for pattern, replacement in self.pii_rules:
            cleaned = pattern.sub(replacement, cleaned)
            
        return cleaned
