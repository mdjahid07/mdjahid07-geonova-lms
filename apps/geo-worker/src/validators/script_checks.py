"""Static checks only. Never execute untrusted submissions in this worker."""
import ast




def check_no_hardcode(script_path, cfg):
    weight = cfg.get("weight", 5)
    forbidden = [str(x) for x in cfg.get("forbid", [])]
    try:
        with open(script_path, "r", encoding="utf-8", errors="replace") as f:
            source = f.read()
        tree = ast.parse(source)
    except Exception as exc:
        return {"type": "NO_HARDCODE", "status": "FAIL",
                "note": f"parse error: {exc}", "weight": weight, "awarded": 0}

    hits = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Constant) and node.value is not None:
            if str(node.value) in forbidden:
                hits.append(str(node.value))
    ok = len(hits) == 0
    return {
        "type": "NO_HARDCODE", "status": "PASS" if ok else "FAIL",
        "forbidden_found": sorted(set(hits)),
        "weight": weight, "awarded": weight if ok else 0,
    }


def check_script_output(script_path, cfg):
    return {"type": "SCRIPT_OUTPUT", "status": "MANUAL_REVIEW",
            "note": "A separate isolated execution service is required.",
            "weight": 0, "awarded": 0}
