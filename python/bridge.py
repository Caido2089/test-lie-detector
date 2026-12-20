"""Parse sources without importing them, or run the suite in an isolated copy."""
import ast
import bisect
import io
import json
import os
import sys
import tokenize
import unittest
from pathlib import Path

SWAPS = {
    ">=": ">", ">": ">=", "<=": "<", "<": "<=", "==": "!=", "!=": "==",
    "+": "-", "-": "+", "*": "/", "/": "*", "//": "*", "%": "*",
    "and": "or", "or": "and", "True": "False", "False": "True",
}


def units(text):
    return len(text.encode("utf-16-le")) // 2


def mutations(file):
    text = Path(file).read_bytes().decode("utf-8")
    bom = int(text.startswith("\ufeff"))
    text = text[bom:]
    tree = ast.parse(text, file)
    lines = text.splitlines(keepends=True)
    offsets = [bom]
    for line in lines:
        offsets.append(offsets[-1] + units(line))
    tokens = []
    for token in tokenize.generate_tokens(io.StringIO(text).readline):
        if token.string in SWAPS and token.type in (tokenize.NAME, tokenize.OP):
            line, col = token.start
            tokens.append(((line, len(lines[line-1][:col].encode())), token))
    keys = [pair[0] for pair in tokens]
    found = {}

    def add(start, end, hint):
        index = bisect.bisect_left(keys, start)
        if index == len(keys) or keys[index] >= end:
            return
        token = tokens[index][1]
        line, col = token.start
        column = units(lines[line-1][:col])
        offset = offsets[line-1] + column
        found[offset] = dict(file=file, start=offset, end=offset+len(token.string),
                             line=line, column=column+1, to=SWAPS[token.string],
                             hint=hint, **{"from": token.string})

    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and type(node.value) is bool:
            add((node.lineno, node.col_offset), (node.end_lineno, node.end_col_offset),
                "Check both boolean outcomes.")
        if isinstance(node, ast.Compare):
            values = [node.left, *node.comparators]
            hint = "Test equality at the boundary, then either side."
        elif isinstance(node, ast.BoolOp):
            values = node.values
            hint = "Make exactly one operand truthy."
        elif isinstance(node, ast.BinOp):
            values = [node.left, node.right]
            hint = "Use unequal nonzero operands and assert the exact result."
        else:
            continue
        for left, right in zip(values, values[1:]):
            add((left.end_lineno, left.end_col_offset), (right.lineno, right.col_offset), hint)
    return [found[key] for key in sorted(found)]


class Result(unittest.TestResult):
    def __init__(self):
        super().__init__()
        self.executed = []

    def startTest(self, test):
        super().startTest(test)
        self.executed.append(test.id())


def execute(report):
    sys.path.insert(0, os.getcwd())
    suite = unittest.defaultTestLoader.discover(".")
    result = Result()
    suite.run(result)
    failed = {test.id() for test, _ in result.failures}
    skipped = {test.id() for test, _ in result.skipped}
    rows = [dict(fullName=name, status="failed" if name in failed else "passed")
            for name in result.executed if name not in skipped]
    data = dict(success=result.wasSuccessful(), numFailedTests=len(failed),
                numPassedTests=len(rows)-len(failed),
                testResults=[dict(name="unittest", assertionResults=rows,
                                  testExecError=bool(result.errors or result.unexpectedSuccesses))])
    Path(report).write_text(json.dumps(data), encoding="utf-8")
    return 0 if result.wasSuccessful() else 1


if __name__ == "__main__":
    if sys.argv[1] == "plan":
        print(json.dumps([mutations(file) for file in json.loads(sys.stdin.buffer.read())]))
    else:
        sys.exit(execute(sys.argv[2]))
