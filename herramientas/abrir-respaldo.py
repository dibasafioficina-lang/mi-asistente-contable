import sys,json,gzip,base64
# Abre un documento del respaldo de Supabase guardado comprimido ({"_gz": ...}, instrucciones v16).
# uso: python3 -I abrir-respaldo.py ARCHIVO.json   (ARCHIVO: la columna datos de respaldo.docs) -> imprime el documento original
o=json.load(open(sys.argv[1],encoding='utf-8'))
if isinstance(o,dict) and set(o)=={"_gz"}: o=json.loads(gzip.decompress(base64.b64decode(o["_gz"])).decode())
print(json.dumps(o,ensure_ascii=False,indent=1))
