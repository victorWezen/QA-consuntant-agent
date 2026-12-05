#!/usr/bin/env python3
"""Lê um OpenAPI 3.x (JSON ou YAML) e imprime a matriz de endpoints com casos de teste sugeridos.

Uso:
    python openapi_to_matrix.py openapi.json
    python openapi_to_matrix.py openapi.yaml --format json

É só um ponto de partida: confirme cada status contra a API real antes de afirmá-lo num teste.
YAML exige PyYAML (pip install pyyaml); JSON funciona sem dependências.
"""
import argparse
import json
import sys

METHODS = ("get", "post", "put", "patch", "delete")
PAGINATION_PARAMS = {"page", "limit", "offset", "cursor", "per_page", "pagesize", "size"}


def load(path):
    with open(path, encoding="utf-8") as f:
        text = f.read()
    if path.lower().endswith((".yaml", ".yml")):
        try:
            import yaml
        except ImportError:
            sys.exit("Arquivo YAML requer PyYAML: pip install pyyaml (ou converta para JSON).")
        return yaml.safe_load(text)
    return json.loads(text)


def resolve(spec, node):
    """Resolve $ref local (#/components/...)."""
    seen = 0
    while isinstance(node, dict) and "$ref" in node and seen < 10:
        ref = node["$ref"]
        if not ref.startswith("#/"):
            return {}
        cur = spec
        for part in ref[2:].split("/"):
            cur = cur.get(part.replace("~1", "/").replace("~0", "~"), {}) if isinstance(cur, dict) else {}
        node = cur
        seen += 1
    return node if isinstance(node, dict) else {}


def body_schema(spec, op):
    rb = resolve(spec, op.get("requestBody", {}))
    for media in ("application/json", "application/x-www-form-urlencoded", "multipart/form-data"):
        content = rb.get("content", {}).get(media)
        if content:
            return rb, media, resolve(spec, content.get("schema", {}))
    return rb, None, {}


def analyze(spec):
    global_security = spec.get("security", [])
    rows = []
    for path, item in (spec.get("paths") or {}).items():
        item = resolve(spec, item)
        shared_params = item.get("parameters", [])
        for method in METHODS:
            op = item.get(method)
            if not op:
                continue
            params = [resolve(spec, p) for p in shared_params + op.get("parameters", [])]
            security = op.get("security", global_security)
            responses = sorted((op.get("responses") or {}).keys())
            rb, media, schema = body_schema(spec, op)
            required_fields = schema.get("required", []) if isinstance(schema, dict) else []

            cases = []
            ok = [c for c in responses if str(c).startswith("2")]
            cases.append(f"caminho feliz → {ok[0] if ok else '2xx (não documentado)'}")
            if security:
                cases.append("sem credencial → 401")
                cases.append("token inválido → 401")
                if "{" in path:
                    cases.append("recurso de outro usuário/tenant → 403 ou 404")
            elif "401" in map(str, responses):
                cases.append("credenciais inválidas → 401")
            if "{" in path:
                cases.append("id inexistente → 404")
                cases.append("id malformado → 400/404")
            if rb:
                if required_fields:
                    cases.append("campo obrigatório ausente (um por vez): " + ", ".join(required_fields))
                cases.append("tipo inválido / valor fora do limite → erro de validação")
            if method == "post" and "409" in map(str, responses):
                cases.append("duplicidade → 409")
            if method == "get" and any(p.get("name", "").lower() in PAGINATION_PARAMS for p in params):
                cases.append("paginação: primeira, última e além do fim; limite máximo")
            if method in ("post", "put", "patch", "delete") and security:
                cases.append("efeito colateral: GET seguinte confirma a mudança; limpar o que criou")
            others = [c for c in responses if not str(c).startswith("2") and str(c) not in ("401", "404", "409")]
            for c in others:
                cases.append(f"resposta documentada {c}")

            rows.append({
                "method": method.upper(),
                "path": path,
                "operationId": op.get("operationId", ""),
                "summary": op.get("summary", ""),
                "auth": bool(security),
                "params": [f"{p.get('name')}({p.get('in')}{', obrigatório' if p.get('required') else ''})" for p in params],
                "body": media or "",
                "responses": [str(r) for r in responses],
                "cases": cases,
            })
    return rows


def to_markdown(spec, rows):
    info = spec.get("info", {})
    out = [f"# Matriz de testes — {info.get('title', 'API')} {info.get('version', '')}".rstrip(), ""]
    out.append(f"{len(rows)} operações. Confirme cada status com a API real (MCP) antes de afirmar no teste.\n")
    out.append("| Operação | Auth | Parâmetros | Corpo | Respostas documentadas |")
    out.append("|---|---|---|---|---|")
    for r in rows:
        out.append(
            f"| `{r['method']} {r['path']}` | {'sim' if r['auth'] else 'não'} | "
            f"{', '.join(r['params']) or '—'} | {r['body'] or '—'} | {', '.join(r['responses']) or '—'} |"
        )
    out.append("")
    for r in rows:
        title = f"{r['method']} {r['path']}" + (f" — {r['summary']}" if r["summary"] else "")
        out.append(f"## {title}")
        out.extend(f"- [ ] {c}" for c in r["cases"])
        out.append("")
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("spec", help="caminho do OpenAPI (.json, .yaml, .yml)")
    ap.add_argument("--format", choices=("md", "json"), default="md")
    args = ap.parse_args()

    spec = load(args.spec)
    if not isinstance(spec, dict) or "paths" not in spec:
        sys.exit("Arquivo não parece um OpenAPI 3.x (sem 'paths').")
    rows = analyze(spec)
    print(json.dumps(rows, ensure_ascii=False, indent=2) if args.format == "json" else to_markdown(spec, rows))


if __name__ == "__main__":
    main()
