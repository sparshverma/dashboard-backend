from abc import ABC, abstractmethod

class Operator(ABC):
    """
    Abstract Base Class for text cleaning and context optimization operators.
    Each operator accepts a text string, applies atomic modifications, and returns the mutated string.
    """
    @abstractmethod
    def process(self, text: str) -> str:
        pass
