import re
from .base import Operator

class ContextMinimizationOperator(Operator):
    """
    Operator to minimize token size by:
    1. Evicting legal disclaimers and boilerplate signatures.
    2. Excising opening/closing conversational fluff.
    3. Formatting clean lines into a structured Markdown document.
    4. Injecting AI categorization headers for prompt caching.
    """
    def __init__(self, source: str = "generic", category: str = "general"):
        self.source = source.title()
        self.category = category.title()

        # Signature delimiters to truncate text
        self.signature_patterns = [
            re.compile(r"^\s*--\s*$", re.MULTILINE),
            re.compile(r"^\s*(best|kind|warm)?\s*regards\b", re.IGNORECASE | re.MULTILINE),
            re.compile(r"^\s*sincerely\b", re.IGNORECASE | re.MULTILINE),
            re.compile(r"^\s*thank you\b", re.IGNORECASE | re.MULTILINE),
            re.compile(r"^\s*thanks\b", re.IGNORECASE | re.MULTILINE),
            re.compile(r"^\s*cheers\b", re.IGNORECASE | re.MULTILINE),
        ]

        # Legal disclaimer indicator keywords
        self.disclaimer_terms = [
            "confidentiality notice",
            "disclosure",
            "intended recipient",
            "privileged",
            "confidential information",
            "email disclaimer",
            "virus-free"
        ]

        # Conversational fluff opening expressions to strip
        self.fluff_openings = [
            re.compile(r"^\s*(hello|hi|hey|dear)\b\s*(\w+)?\s*[,.!]*\s*", re.IGNORECASE),
            re.compile(r"^\s*hope\s+(you\s+are\s+doing\s+well|this\s+email\s+finds\s+you\s+well)[,.!]*\s*", re.IGNORECASE),
        ]

    def process(self, text: str) -> str:
        if not text:
            return ""

        # 1. Truncate at signature block (earliest match)
        earliest_match_idx = len(text)
        found_match = False
        for pattern in self.signature_patterns:
            match = pattern.search(text)
            if match and match.start() < earliest_match_idx:
                earliest_match_idx = match.start()
                found_match = True
        
        truncated_text = text[:earliest_match_idx] if found_match else text

        # Split into lines for line-by-line pruning
        lines = [line.strip() for line in truncated_text.splitlines()]

        # 2. Filter out legal disclaimer boilerplate lines
        pruned_lines = []
        for line in lines:
            if not line:
                pruned_lines.append("")
                continue
            
            # Check if line contains any legal disclaimer keyword
            line_lower = line.lower()
            if any(term in line_lower for term in self.disclaimer_terms):
                continue
            
            pruned_lines.append(line)

        # Re-join and clean double line breaks
        cleaned_text = "\n".join(pruned_lines).strip()
        cleaned_text = re.sub(r"\n{3,}", "\n\n", cleaned_text)

        # 3. Strip conversational opening fluff from the beginning
        changed = True
        while changed:
            changed = False
            for pattern in self.fluff_openings:
                match = pattern.match(cleaned_text)
                if match:
                    cleaned_text = cleaned_text[match.end():].strip()
                    changed = True

        if not cleaned_text:
            return ""

        # 4. Convert to structured Markdown paragraphs/bullets
        markdown_blocks = []
        raw_blocks = cleaned_text.split("\n\n")
        
        for block in raw_blocks:
            block = block.strip()
            if not block:
                continue
            
            # Check if block is already formatted as bullet/numbering
            if block.startswith("- ") or block.startswith("* ") or re.match(r"^\d+\.\s+", block):
                markdown_blocks.append(block)
            else:
                # Format plain paragraph
                markdown_blocks.append(block)

        markdown_body = "\n\n".join(markdown_blocks)

        # 5. Inject AI Categorization Headers
        envelope = f"# [Domain: {self.source}]\n## [Context: {self.category}]\n\n{markdown_body}"
        return envelope
