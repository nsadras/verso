"""Deterministic model used only by browser tests; production always uses LiteLLM."""
import asyncio
import os
import importlib
from pathlib import Path
from tempfile import TemporaryDirectory

from backend.app import create_app
from backend.actions import ACTION_INSTRUCTIONS
from backend.credentials import Credentials
from backend.ink import vision_challenge
from backend.transcription import TRANSCRIPTION_PROMPT
from backend.provider import ResponseLimitReached

# Deterministic stand-in for image recognition; never used by the production provider.
importlib.import_module('backend.app').vision_challenge = lambda: vision_challenge('ABCDEF12')


class BrowserProvider:
    async def stream(self, settings, messages, api_key):
        current = messages[-1]["content"]
        if isinstance(current, list):
            current = current[0]["text"]
            if current.startswith('Read the eight-character code'):
                yield 'ABCDEF12'
                return
        if messages[0]['content'] == TRANSCRIPTION_PROMPT:
            if settings.model == 'conversion-diagram':
                yield Path(__file__).with_name('fixtures').joinpath('tikz.md').read_text()
                return
            yield '# Euler’s identity\n\nWhy is $i^2=-1$?\n\n$$\ne^{i\\pi}+1=0\n$$\n'
            if settings.model.startswith('conversion-slow'):
                await asyncio.sleep(60)
            else:
                await asyncio.sleep(.15)
            if settings.model.startswith('conversion-fail'):
                raise RuntimeError('A simulated transcription failure')
            if settings.model.startswith('conversion-limit'):
                raise ResponseLimitReached()
            return
        action = next((name for name, instruction in ACTION_INSTRUCTIONS.items() if current.startswith(instruction)), None)
        if action:
            current = current.split("<notebook-passage>\n", 1)[1].rsplit("\n</notebook-passage>", 1)[0]
        if current == "fail":
            raise RuntimeError("A simulated provider failure")
        if current in {"math-response", "table-response", "tikz-response"}:
            answer = Path(__file__).with_name("fixtures").joinpath(f"{current.removesuffix('-response')}.md").read_text()
            for offset in range(0, len(answer), 24):
                yield answer[offset:offset + 24]
                await asyncio.sleep(0.03)
            return
        if current == "long-response":
            for paragraph in range(1, 31):
                yield f"Paragraph {paragraph}. A longer reply can unfold across several screens while leaving every part available to read.\n\n"
                await asyncio.sleep(0.1)
            yield "End of the long reply."
            return
        answer = "A response to: " + current
        if action:
            answer = {
                "explore": "Consider how this idea connects to linearity.",
                "check": "This is accurate, with one qualification: the map must be linear.",
                "test_me": "How would doubling the input change the output, and why?",
            }[action]
        if current == "my reasoning" and any(ACTION_INSTRUCTIONS["test_me"] in str(message["content"]) for message in messages[:-1]):
            answer = "Your reasoning uses linearity: doubling the input doubles the output."
        if current == "recall":
            answer = "I remember: " + str(messages[1]["content"])
        if current == 'recall-image':
            answer = 'The handwritten image is still in context.' if any(isinstance(message['content'], list) for message in messages[:-1]) else 'No image in context.'
        for word in answer.split(" "):
            yield word + " "
            await asyncio.sleep(3 if current == "slow" else 0.35 if current == "focus-check" else 0.01)


data = TemporaryDirectory(prefix="verso-browser-tests-")
os.environ["VERSO_ORIGINS"] = "http://127.0.0.1:8011"
credentials = Credentials()
credentials.backend = None
app = create_app(Path(data.name) / "test.sqlite3", BrowserProvider(), credentials)
