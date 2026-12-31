"""Real-world interop tests: Node (Simple Tools) <-> PyArrow, DuckDB & OpenPyXL."""
import datetime
import decimal
import json
import os
import subprocess
import tempfile
import uuid

import duckdb
import openpyxl
import pyarrow as pa
import pyarrow.parquet as pq


def run_node(js_code, env_extra=None):
    env = os.environ.copy()
    if env_extra:
        env.update(env_extra)
    res = subprocess.run(["node", "-e", js_code], capture_output=True, text=True, env=env)
    if res.returncode != 0:
        raise AssertionError(f"Node failed:\nSTDOUT:\n{res.stdout}\nSTDERR:\n{res.stderr}")
    return res.stdout


with tempfile.TemporaryDirectory() as tmp:
    uncomp_pq = os.path.join(tmp, "uncomp.parquet")
    snappy_pq = os.path.join(tmp, "snappy.parquet")
    out_xlsx = os.path.join(tmp, "out.xlsx")

    # A. Generate Parquet (UNCOMPRESSED & SNAPPY) and XLSX via our pure-JS engine
    run_node(
        """
        const fs = require('fs');
        const CC = require('./convert-core.js');
        const XC = require('./xlsx-core.js');
        const tbl = {
          headers: ['id', 'name', 'score', 'active', 'ship_date', 'created_at', 'big_id'],
          rows: [
            [1, 'Ada "Lovelace"', 98.5, 'true', '2027-01-02', '2026-12-30T14:22:10Z', '9007199254740993'],
            [2, 'Sam, Patel', null, 'false', null, '2026-12-30T15:05:00Z', '9007199254740994'],
            [3, 'Café 🚀', 91.25, 'true', '2027-01-05', '2026-12-30T16:40:00Z', '9007199254740995']
          ]
        };
        fs.writeFileSync(process.env.UNCOMP_PQ, CC.writeParquet(tbl, { parquetCompression: 'uncompressed' }));
        fs.writeFileSync(process.env.SNAPPY_PQ, CC.writeParquet(tbl, { parquetCompression: 'snappy' }));
        fs.writeFileSync(process.env.OUT_XLSX, XC.writeXlsx(tbl, { sheetName: 'Orders' }));
        """,
        {"UNCOMP_PQ": uncomp_pq, "SNAPPY_PQ": snappy_pq, "OUT_XLSX": out_xlsx},
    )

    # B. Validate JS-written Parquet files with real PyArrow and DuckDB
    for label, pth in [("UNCOMPRESSED", uncomp_pq), ("SNAPPY", snappy_pq)]:
        t = pq.read_table(pth)
        assert t.num_rows == 3, f"{label}: expected 3 rows, got {t.num_rows}"
        assert t.column_names == ["id", "name", "score", "active", "ship_date", "created_at", "big_id"]
        py_rows = t.to_pylist()
        assert py_rows[0]["name"] == 'Ada "Lovelace"'
        assert py_rows[1]["score"] is None
        assert py_rows[1]["ship_date"] is None
        assert py_rows[2]["name"] == "Café 🚀"
        assert py_rows[0]["big_id"] == 9007199254740993
        assert str(py_rows[0]["ship_date"]) == "2027-01-02"

        d_rows = duckdb.sql(f"SELECT id, name, score, active, ship_date, big_id FROM read_parquet('{pth}')").fetchall()
        assert len(d_rows) == 3
        assert d_rows[2][1] == "Café 🚀"
        assert d_rows[1][2] is None
        assert d_rows[0][5] == 9007199254740993
        print(f"PASS: PyArrow & DuckDB read JS-written {label} Parquet")

    # C. Validate JS-written XLSX with real OpenPyXL
    wb = openpyxl.load_workbook(out_xlsx)
    assert wb.sheetnames == ["Orders"]
    ws = wb["Orders"]
    assert ws.cell(1, 1).value == "id"
    assert ws.cell(2, 2).value == 'Ada "Lovelace"'
    assert ws.cell(2, 3).value == 98.5
    assert ws.cell(2, 4).value is True
    assert ws.cell(3, 3).value is None
    assert ws.cell(4, 2).value == "Café 🚀"
    assert ws.cell(2, 7).value == "9007199254740993"
    print("PASS: OpenPyXL read JS-written XLSX")

    # D. Write real PyArrow Parquet files across codecs, encodings, V2, logical & nested types
    sample_uuid = uuid.UUID("550e8400-e29b-41d4-a716-446655440000")
    pa_tbl = pa.table({
        "cat": pa.array(["alpha", "beta", "alpha", None], type=pa.string()),
        "qty": pa.array([10, 20, 30, 40], type=pa.int64()),
        "price": pa.array([decimal.Decimal("12.34"), decimal.Decimal("-0.50"), decimal.Decimal("0.00"), decimal.Decimal("99.99")], type=pa.decimal128(10, 2)),
        "dt": pa.array([datetime.date(2027, 1, 2), None, datetime.date(2027, 1, 5), datetime.date(2026, 12, 30)], type=pa.date32()),
        "ts": pa.array([datetime.datetime(2026, 12, 30, 14, 22, 10)] * 4, type=pa.timestamp("us")),
        "uid": pa.array([sample_uuid.bytes] * 4, type=pa.uuid() if hasattr(pa, "uuid") else pa.binary(16)),
        "ok": pa.array([True, False, True, None], type=pa.bool_()),
        "user": pa.array([{"city": "London"}, {"city": "Mumbai"}, {"city": "Tokyo"}, None], type=pa.struct([("city", pa.string())])),
        "tags": pa.array([["a", "b"], [], ["c"], ["d", "e"]], type=pa.list_(pa.string())),
    })

    for comp, ver, use_dict in [
        ("SNAPPY", "1.0", True),
        ("GZIP", "1.0", True),
        ("LZ4_RAW", "2.6", True),
    ]:
        pa_path = os.path.join(tmp, f"pa_{comp.lower()}.parquet")
        pq.write_table(pa_tbl, pa_path, compression=comp, data_page_version="2.0" if ver == "2.6" else "1.0", use_dictionary=use_dict)
        out = run_node(
            """
            const fs = require('fs');
            const CC = require('./convert-core.js');
            (async () => {
              const buf = new Uint8Array(fs.readFileSync(process.env.PA_PQ));
              const res = await CC.readParquetAsync(buf);
              console.log(JSON.stringify({ headers: res.headers, objects: res.objects, info: res.metaInfo }));
            })().catch(e => { console.error(e); process.exit(1); });
            """,
            {"PA_PQ": pa_path},
        )
        parsed = json.loads(out)
        objs = parsed["objects"]
        assert len(objs) == 4, f"{comp}: got {len(objs)} rows"
        assert objs[0]["cat"] == "alpha" and objs[3]["cat"] is None, f"{comp} cat: {objs}"
        assert objs[0]["qty"] == 10 and objs[3]["qty"] == 40
        assert objs[0]["price"] == "12.34" and objs[1]["price"] == "-0.50"
        assert objs[0]["dt"] == "2027-01-02" and objs[1]["dt"] is None
        assert objs[0]["ts"].startswith("2026-12-30T14:22:10")
        assert objs[0]["ok"] is True and objs[1]["ok"] is False and objs[3]["ok"] is None
        assert objs[0]["user.city"] == "London" and objs[3]["user.city"] is None
        assert objs[0]["tags.list.element"] == ["a", "b"] or any(k.startswith("tags") for k in objs[0].keys())
        tag_key = next(k for k in objs[0].keys() if k.startswith("tags"))
        assert objs[0][tag_key] == ["a", "b"] and objs[1][tag_key] == [] and objs[3][tag_key] == ["d", "e"], f"{comp} tags: {objs}"
        print(f"PASS: Node read real PyArrow {comp} v{ver} Parquet ({', '.join(parsed['info'])})")

    # E. Write real multi-sheet DEFLATE XLSX via OpenPyXL and read via Node XlsxCore
    in_xlsx = os.path.join(tmp, "in.xlsx")
    wb2 = openpyxl.Workbook()
    ws1 = wb2.active
    ws1.title = "Sales"
    ws1.append(["id", "item", "price", "in_stock", "sold_on"])
    ws1.append([1, "Café Mug 🚀", 14.5, True, datetime.date(2026, 12, 30)])
    ws1.append([2, "Notebook", 9.99, False, None])
    ws2 = wb2.create_sheet("Summary")
    ws2.append(["metric", "value"])
    ws2.append(["total_items", 2])
    wb2.save(in_xlsx)

    x_out = run_node(
        """
        const fs = require('fs');
        const XC = require('./xlsx-core.js');
        (async () => {
          const buf = new Uint8Array(fs.readFileSync(process.env.IN_XLSX));
          const s0 = await XC.readXlsxAsync(buf, { sheetIndex: 0 });
          const s1 = await XC.readXlsxAsync(buf, { sheetIndex: 1 });
          console.log(JSON.stringify({ s0, s1 }));
        })().catch(e => { console.error(e); process.exit(1); });
        """,
        {"IN_XLSX": in_xlsx},
    )
    xp = json.loads(x_out)
    assert xp["s0"]["sheets"] == ["Sales", "Summary"]
    assert xp["s0"]["rows"][0][1] == "Café Mug 🚀"
    assert xp["s0"]["rows"][0][3] == "true"
    assert xp["s0"]["rows"][0][4] == "2026-12-30"
    assert xp["s1"]["rows"][0] == ["total_items", "2"]
    print("PASS: Node read real multi-sheet OpenPyXL DEFLATE XLSX")
