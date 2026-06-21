import logging
from typing import List, Tuple
from .cleaners import StripHtmlOperator, NoiseFilteringOperator, MaskPiiOperator
from .trimmer import ContextMinimizationOperator

logger = logging.getLogger("pipeline")

_model = None

def get_embedding_model():
    global _model
    if _model is None:
        try:
            from sentence_transformers import SentenceTransformer
            logger.info("Loading local SentenceTransformer model (all-MiniLM-L6-v2)...")
            _model = SentenceTransformer("all-MiniLM-L6-v2")
            logger.info("SentenceTransformer model loaded successfully.")
        except Exception as e:
            logger.warning(f"Could not load SentenceTransformer locally: {e}. Fallback to dummy embeddings.")
            _model = False
    return _model


class DataCleaningPipeline:
    """
    Executes text cleaning and context optimization operators in series,
    and generates vector embeddings for the sanitized output.
    """
    def __init__(self, source: str = "generic", category: str = "general"):
        self.operators = [
            StripHtmlOperator(),
            NoiseFilteringOperator(),
            MaskPiiOperator(),
            ContextMinimizationOperator(source=source, category=category)
        ]

    def run(self, text: str) -> Tuple[str, List[float]]:
        current_text = text
        for op in self.operators:
            current_text = op.process(current_text)

        embedding = self._generate_embedding(current_text)
        return current_text, embedding

    def _generate_embedding(self, text: str) -> List[float]:
        if not text:
            return [0.0] * 384

        model = get_embedding_model()
        if model:
            try:
                vectors = model.encode([text])
                return vectors[0].tolist()
            except Exception as e:
                logger.error(f"Error computing text embedding: {e}")

        return [0.0] * 384
