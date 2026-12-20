#!/usr/bin/env python3
"""Descarga el catálogo crudo de SMMProvider (solo lectura) para regenerar
el snapshot precomputado. Usa el conector seguro custom.smmprovider-api;
la clave nunca se imprime ni se guarda."""
import importlib.util
import json
import sys

HELPER = "/home/hatch/workspace/custom-connectors/custom.smmprovider-api/bin/smmprovider.py"
spec = importlib.util.spec_from_file_location("smm", HELPER)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

out = sys.argv[1] if len(sys.argv) > 1 else "/tmp/krave-services-raw.json"
data = mod.api_call("services")
if not isinstance(data, list) or not data:
    print("Respuesta inválida del proveedor", file=sys.stderr)
    sys.exit(1)
with open(out, "w") as f:
    json.dump(data, f)
print(f"{len(data)} servicios -> {out}")
