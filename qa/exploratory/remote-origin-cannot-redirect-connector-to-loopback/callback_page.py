"""Read the result kind and its own heading from the pinned sign-in result page."""
import json
import sys
from html.parser import HTMLParser


class ResultPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.results = []
        self.div_depth = 0
        self.heading = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "div":
            if self.div_depth:
                self.div_depth += 1
            if attrs.get("data-testid") == "auth-result":
                self.results.append((attrs.get("data-result-kind"), []))
                self.div_depth = 1
        elif self.div_depth and tag == "h1" and attrs.get("data-sk-slot") == "auth-heading":
            self.heading = []

    def handle_data(self, data):
        if self.heading is not None:
            self.heading.append(data)

    def handle_endtag(self, tag):
        if tag == "h1" and self.heading is not None:
            self.results[-1][1].append("".join(self.heading).strip())
            self.heading = None
        if tag == "div" and self.div_depth:
            self.div_depth -= 1
            if not self.div_depth:
                self.heading = None

    def evidence(self):
        if len(self.results) == 1:
            kind, headings = self.results[0]
            if len(headings) == 1:
                return {"result_kind": kind, "heading": headings[0]}
        return {"result_kind": None, "heading": None}


if __name__ == "__main__":
    page = ResultPage()
    page.feed(sys.stdin.read())
    page.close()
    print(json.dumps(page.evidence()))
