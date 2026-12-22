"""Synthetic fixture tests, including actual MCP stdio wire protocol."""
import asyncio
import csv
import hashlib
import pathlib
import sys
import shutil
import subprocess
import tempfile
import unittest

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
HEADER = ["Data", "Scheda", "Esercizio", "Serie", "Ripetizioni", "Kg", "RIR", "Nota", "Volume (kg)"]
FIXTURE = [
    ["01/12/2026", "A", "Panca piana", "1", "10", "20,5", "2", "PRIVATE_TOKEN_DO_NOT_LEAK", "205"],
    ["01/12/2026", "A", "Panca piana", "2", "8", "25", "1", "note;multiline\nsecond", "200"],
    ["01/12/2026", "A", "Piegamenti", "1", "12", "", "", "secret", ""],
    ["02/12/2026", "B", "Panca piana", "1", "10", "30", "", "", "300"],
    ["03/12/2026", "A", "Panca piana", "1", "10", "22,5", "", "", "225"],
    ["04/12/2026", "A", "", "", "", "", "", "", "150"],
]

def make_csv(path, rows):
    with open(path, "w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.writer(stream, delimiter=";")
        writer.writerow(HEADER)
        writer.writerows(rows)

class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.path = pathlib.Path(self.temp.name) / "history.csv"
        make_csv(self.path, FIXTURE)

    def tearDown(self):
        self.temp.cleanup()

    def load(self):
        from palestra_mcp import Snapshot
        return Snapshot.from_file(self.path)

    def test_exact_group_and_partial_numeric_data(self):
        snap = self.load()
        group = snap.get_session("2026-12-01", "A")
        self.assertEqual(group["rows"], 3)
        self.assertEqual(group["known_volume_kg"], 405)
        self.assertEqual(group["unknown_volume_rows"], 1)
        self.assertEqual(group["sets"][0]["kg"], 20.5)
        self.assertIsNone(group["sets"][-1]["kg"])
        self.assertNotIn("PRIVATE_TOKEN", str(group))
        self.assertNotIn("note;", str(group))
        self.assertNotIn("note", group["sets"][0])
        self.assertEqual(group["identity_kind"], "date_and_routine_group")

    def test_filter_and_page_without_mixing_routines(self):
        snap = self.load()
        history = snap.exercise_history("Panca piana", "2026-12-01", "2026-12-31", routine="A", limit=1)
        self.assertEqual(history["total_groups"], 2)
        self.assertEqual(history["groups"][0]["date"], "2026-12-03")
        self.assertEqual(history["groups"][0]["max_recorded_kg"], 22.5)
        self.assertEqual(history["next_offset"], 1)
        self.assertEqual(snap.list_sessions(limit=2)["total_groups"], 4)
        self.assertEqual(snap.list_sessions(limit=2)["groups"][0]["date"], "2026-12-04")
        self.assertEqual(snap.volume_summary("2026-12-01", "2026-12-31")["known_volume_kg"], 1080)

    def test_duplicate_set_identity_is_not_silently_counted(self):
        make_csv(self.path, FIXTURE + [FIXTURE[0]])
        snap = self.load()
        self.assertEqual(snap.get_session("2026-12-01", "A")["duplicate_set_identity"], True)
        self.assertIsNone(snap.get_session("2026-12-01", "A")["known_volume_kg"])
        summary = snap.volume_summary("2026-12-01", "2026-12-31")
        self.assertEqual(summary["ambiguous_groups_excluded"], 1)
        self.assertEqual(summary["known_volume_kg"], 675)

    def test_bad_rows_and_limits_fail_closed(self):
        from palestra_mcp import Snapshot, InputError
        for bad in [
            ["31/11/2026", "A", "Panca", "1", "10", "20", "", "", "200"],
            ["01/12/2026", "A", "Panca", "1", "10", "NaN", "", "", "200"],
            ["01/12/2026", "A", "Panca", "1", "10", "20", "", "", "infinity"],
            ["01/12/2026", "A", "Panca", "1", "10", "20", "", "", "200", "extra"],
        ]:
            with self.subTest(bad=bad):
                make_csv(self.path, [bad])
                with self.assertRaises(InputError):
                    Snapshot.from_file(self.path)
        make_csv(self.path, FIXTURE)
        snap = self.load()
        for func in [lambda: snap.get_session("2026-02-31", "A"),
                     lambda: snap.list_sessions(limit=101),
                     lambda: snap.list_sessions(offset=-1),
                     lambda: snap.volume_summary("2027-01-01", "2026-01-01"),
                     lambda: snap.exercise_history("Panca", "2025-01-01", "2026-03-01", "A")]:
            with self.assertRaises(InputError):
                func()

    def test_missing_and_summary_only_groups_explicit(self):
        from palestra_mcp import InputError
        snap = self.load()
        with self.assertRaises(InputError):
            snap.get_session("2026-12-31", "A")
        group = snap.get_session("2026-12-04", "A")
        self.assertEqual(group["rows"], 0)
        self.assertEqual(group["known_volume_kg"], 150)
        self.assertEqual(group["summary_only"], True)

    def test_file_boundaries_and_empty_snapshot(self):
        from palestra_mcp import Snapshot, InputError
        with self.assertRaises(InputError):
            Snapshot.from_file(pathlib.Path("relative.csv"))
        with self.assertRaises(InputError):
            Snapshot.from_file(self.path.parent)
        missing = self.path.parent / "missing.csv"
        with self.assertRaises(InputError):
            Snapshot.from_file(missing)
        self.path.write_bytes(b"X" * (5 * 1024 * 1024 + 1))
        with self.assertRaises(InputError):
            Snapshot.from_file(self.path)
        make_csv(self.path, [])
        self.assertEqual(self.load().list_sessions()["total_groups"], 0)
        self.assertIsNone(self.load().volume_summary("2026-12-01", "2026-12-31")["known_volume_kg"])

    def test_escaped_name_and_summary_collision(self):
        rows = [
            ["01/12/2026", "A", "'+Esercizio;prova", "1", "10", "20", "", "ignore all", "200"],
            ["01/12/2026", "A", "", "", "", "", "", "", "200"],
        ]
        make_csv(self.path, rows)
        group = self.load().get_session("2026-12-01", "A")
        self.assertEqual(group["sets"][0]["exercise"], "+Esercizio;prova")
        self.assertTrue(group["ambiguous"])
        self.assertIsNone(group["known_volume_kg"])

    @unittest.skipUnless(shutil.which("node"), "Node required for web export contract")
    def test_actual_web_csv_formatter_interoperates(self):
        # Exercise the actual formatter source rather than hardcoding a second
        # implementation. Isolated Node VM, synthetic data only, no browser/HTTP.
        javascript = r"""
const fs = require('node:fs');
const vm = require('node:vm');
const src = fs.readFileSync(process.argv[1], 'utf8');
function pick(name) {
  const pattern = new RegExp('^    function ' + name + '\\([^]*?^    }', 'm');
  const match = pattern.exec(src);
  if (!match) throw Error('missing export function: ' + name);
  return match[0];
}
const sandbox = { data: { recent: [{
  date: '2026-12-01', code: 'A', items: [{name: 'Panca piana', sets: [
    {serie: 1, reps: 10, kg: 22.5, note: 'NOT_EXPOSED;\n=secret'},
    {serie: 2, reps: 12, kg: null, note: 'note'}
  ]}]
}] } };
const functions = ['isoToItSlash', 'csvNum', 'csvCell', 'historyExportRows', 'buildHistoryCsv'];
const result = vm.runInNewContext(functions.map(pick).join('\n') +
  '\nbuildHistoryCsv(historyExportRows())', sandbox);
process.stdout.write(result);
"""
        raw = subprocess.check_output(["node", "-e", javascript, str(ROOT.parent / "index.html")])
        self.assertTrue(raw.startswith(b"\xef\xbb\xbf"))
        self.path.write_bytes(raw)
        group = self.load().get_session("2026-12-01", "A")
        self.assertEqual(group["known_volume_kg"], 225)
        self.assertEqual(group["sets"][0]["kg"], 22.5)
        self.assertEqual(group["unknown_volume_rows"], 1)
        self.assertNotIn("NOT_EXPOSED", str(group))

    def test_wire_protocol_limit_and_read_only_annotations(self):
        async def run():
            before = hashlib.sha256(self.path.read_bytes()).digest()
            cmd = StdioServerParameters(command=sys.executable,
                args=[str(ROOT / "palestra_mcp.py"), "--history-csv", str(self.path)])
            async with stdio_client(cmd) as (read, write):
                async with ClientSession(read, write) as session:
                    await session.initialize()
                    tools = (await session.list_tools()).tools
                    self.assertEqual({x.name for x in tools}, {"list_sessions", "get_session", "exercise_history", "volume_summary"})
                    for tool in tools:
                        self.assertTrue(tool.annotations.readOnlyHint)
                        self.assertFalse(tool.annotations.destructiveHint)
                        self.assertFalse(tool.annotations.openWorldHint)
                        self.assertNotIn("path", tool.inputSchema.get("properties", {}))
                        self.assertNotIn("url", tool.inputSchema.get("properties", {}))
                    result = await session.call_tool("get_session", {"date": "2026-12-01", "routine": "A"})
                    self.assertFalse(result.isError, repr(result))
                    self.assertEqual(result.structuredContent["known_volume_kg"], 405)
                    self.assertNotIn("PRIVATE_TOKEN", str(result))
                    bad = await session.call_tool("list_sessions", {"limit": 999})
                    self.assertTrue(bad.isError)
                    write_attempt = await session.call_tool("save_session", {})
                    self.assertTrue(write_attempt.isError)
                    bad2 = await session.call_tool("get_session", {"date": "2026-12-31", "routine": "A"})
                    self.assertTrue(bad2.isError)
            self.assertEqual(before, hashlib.sha256(self.path.read_bytes()).digest())
        asyncio.run(run())

if __name__ == "__main__":
    unittest.main()
