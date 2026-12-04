import json, os, urllib.request, re, zlib

SEASON_2026 = "e88b4e43-2209-47aa-8e83-0e0b1cedde6e"
CAT_MOTOGP = "e8c110ad-64aa-4e8e-8a86-f2f152f6a942"

HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; GitHubActions-EventUpdater/2.0)"}

FULL_NUM_TO_RIDER = {
    93: "Marc Marquez",
    89: "Jorge Martin",
    63: "Francesco Bagnaia",
    79: "Ai Ogura",
    49: "Fabio Di Giannantonio",
    37: "Pedro Acosta",
    25: "Raul Fernandez",
    54: "Fermin Aldeguer",
    11: "Diogo Moreira",
    33: "Brad Binder",
    36: "Joan Mir",
    10: "Luca Marini",
    21: "Franco Morbidelli",
    43: "Jack Miller",
    7:  "Toprak Razgatlioglu",
    76: "Toprak Razgatlioglu",
    12: "Maverick Viñales",
    20: "Fabio Quartararo",
    23: "Enea Bastianini",
    42: "Alex Rins",
    30: "Takaaki Nakagami",
    15: "Somkiat Chantra",
    35: "Cal Crutchlow",
    73: "Alex Marquez",
    8:  "Alex Marquez",
    72: "Marco Bezzecchi",
    44: "Pol Espargaro",
    41: "Aleix Espargaro",
    47: "Augusto Fernandez",
    27: "Iker Lecuona",
    51: "Michele Pirro",
    32: "Lorenzo Savadori",
    94: "Jonas Folger",
    5:  "Johann Zarco",
    96: "Jake Dixon",
    87: "Remy Gardner",
    26: "Dani Pedrosa",
    6:  "Stefan Bradl",
    29: "Andrea Iannone",
    4:  "Andrea Dovizioso",
}

def http_get(url):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.load(resp)

def download_bytes(url):
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            if resp.status == 200:
                return resp.read()
    except Exception as e:
        print(f"  [PDF Download] Info: {url} -> {e}")
    return None

def clean_name(name):
    if not name: return "Rider"
    clean = " ".join(name.strip().split())
    words = []
    for w in clean.split(" "):
        if len(w) >= 2 and w.isupper():
            words.append(w.capitalize())
        else:
            words.append(w)
    clean = " ".join(words)
    u = clean.upper()
    if "VINALES" in u or "VIÑALES" in u or re.search(r"VI.ALES", u): return "Maverick Viñales"
    if "MUÑOZ" in u or "MUNOZ" in u or re.search(r"MU.OZ", u):
        return "David Muñoz" if "DAVID" in u else "Daniel Muñoz"
    if re.search(r"\b[ÖO]NC[ÜU]\b", u):
        return "Deniz Öncü" if "DENIZ" in u else "Can Öncü"
    if "GIANNANTONIO" in u: return "Fabio Di Giannantonio"
    return clean

def normalize_rider_name(raw_name):
    if not raw_name: return "Rider"
    n = raw_name.upper()
    if "MARQUEZ" in n and "MARC" in n and "MARCOS" not in n: return "Marc Marquez"
    if "MARQUEZ" in n and ("ALEX" in n or r"A\EX" in n): return "Alex Marquez"
    if "BEZZECCHI" in n: return "Marco Bezzecchi"
    if "JORGE" in n and "MARTIN" in n: return "Jorge Martin"
    if "GIANNANTONIO" in n: return "Fabio Di Giannantonio"
    if "ACOSTA" in n: return "Pedro Acosta"
    if "AUGUSTO" in n and "FERNAN" in n: return "Augusto Fernandez"
    if "ADRIAN" in n and "FERNAN" in n: return "Adrian Fernandez"
    if "RAUL" in n and "FERNAN" in n: return "Raul Fernandez"
    if "EGUER" in n or r"ALDE\UER" in n: return "Fermin Aldeguer"
    if "MARINI" in n: return "Luca Marini"
    if "ZARCO" in n: return "Johann Zarco"
    if "MOREIRA" in n: return "Diogo Moreira"
    if "MORBI" in n: return "Franco Morbidelli"
    if "BAGNAIA" in n or r"BA\NAIA" in n: return "Francesco Bagnaia"
    if "BINDER" in n and "DARRYN" not in n: return "Brad Binder"
    if "BASTIANINI" in n: return "Enea Bastianini"
    if "ALEIX" in n and "ESPARGARO" in n: return "Aleix Espargaro"
    if "POL" in n and "ESPARGARO" in n: return "Pol Espargaro"
    if "MILLER" in n: return "Jack Miller"
    if "RINS" in n: return "Alex Rins"
    if "JOAN" in n and "MIR" in n: return "Joan Mir"
    if "QUARTARARO" in n: return "Fabio Quartararo"
    if "VIÑALES" in n or "VINALES" in n or "VI.ALES" in n or re.search(r"VI.ALES", n): return "Maverick Viñales"
    if "OGURA" in n or r"O\URA" in n: return "Ai Ogura"
    if "RAZGATLIOGLU" in n or "TOPRAK" in n: return "Toprak Razgatlioglu"
    if "CHANTRA" in n: return "Somkiat Chantra"
    if "PIRRO" in n: return "Michele Pirro"
    if "NAKAGAMI" in n: return "Takaaki Nakagami"
    if "SAVADORI" in n: return "Lorenzo Savadori"
    if "FOLGER" in n: return "Jonas Folger"
    if "CRUTCHLOW" in n: return "Cal Crutchlow"
    if "LECUONA" in n: return "Iker Lecuona"
    if "DIXON" in n: return "Jake Dixon"
    if "GARDNER" in n: return "Remy Gardner"
    return clean_name(raw_name)

def format_class(sess_id):
    if not sess_id: return []
    url = f"https://api.motogp.pulselive.com/motogp/v1/results/session/{sess_id}/classification?categoryUuid={CAT_MOTOGP}"
    try:
        data = http_get(url)
        classification = data.get('classification', [])
        formatted = []
        for idx, c in enumerate(classification, start=1):
            r_name = normalize_rider_name(c.get('rider', {}).get('full_name') if c.get('rider') else 'Rider')
            pos_val = c.get('position', idx)
            laps_val = c.get('total_laps') if c.get('total_laps') is not None else (c.get('laps') if c.get('laps') is not None else "-")
            time_val = c.get('time') if c.get('time') else (c.get('best_lap', {}).get('time') if c.get('best_lap') else "-")
            pts_val = c.get('points', None)
            status_val = c.get('status', 'INSTND')
            formatted.append({
                "pos": pos_val,
                "rider": r_name,
                "laps": laps_val,
                "time": time_val if time_val else "-",
                "status": status_val,
                "pts": pts_val
            })
        return formatted
    except Exception as e:
        print(f"Error fetching session {sess_id}: {e}")
        return []

def format_cond(sess):
    if not sess:
        return ""
    if sess.get('status') == 'CANCELLED':
        return "Cancelled"
    if sess.get('status') != 'FINISHED':
        return ""
    c = sess.get('condition') or {}
    tr = str(c.get('track') or '').strip()
    air_num = re.sub(r'[^0-9\-]', '', str(c.get('air') or ''))
    ground_num = re.sub(r'[^0-9\-]', '', str(c.get('ground') or ''))
    if not air_num and not ground_num:
        return ""
    tr_label = tr if tr else "Dry"
    air_label = f"{air_num}°C" if air_num else "--"
    ground_label = f"{ground_num}°C" if ground_num else "--"
    return f"{tr_label} | Air: {air_label} | Track: {ground_label}"

# --- PDF PARSING HELPERS (PURE PYTHON, NO DEPENDENCIES) ---

def decompress_stream(data):
    if not data: return None
    try:
        return zlib.decompress(data)
    except Exception:
        pass
    try:
        return zlib.decompress(data, -zlib.MAX_WBITS)
    except Exception:
        pass
    try:
        return zlib.decompress(data[2:], -zlib.MAX_WBITS)
    except Exception:
        return None

def parse_cmap_clean(raw_bytes):
    if not raw_bytes: return {}
    cmap = {}
    try:
        txt = raw_bytes.decode('utf-8', errors='ignore')
    except Exception:
        txt = str(raw_bytes)

    range_blocks = re.findall(r'beginbfrange(.*?)endbfrange', txt, re.DOTALL)
    for rb in range_blocks:
        r_matches = re.findall(r'<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>', rb)
        for s_hex, e_hex, d_hex in r_matches:
            s_start = int(s_hex, 16)
            s_end = int(e_hex, 16)
            d_start = int(d_hex, 16)
            for i in range(s_end - s_start + 1):
                cmap[s_start + i] = chr(d_start + i)

    char_blocks = re.findall(r'beginbfchar(.*?)endbfchar', txt, re.DOTALL)
    for cb in char_blocks:
        c_matches = re.findall(r'<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>', cb)
        for s_hex, d_hex in c_matches:
            src = int(s_hex, 16)
            dst = int(d_hex, 16)
            cmap[src] = chr(dst)
    return cmap

def parse_dorna_analysis_pdf(pdf_bytes):
    ascii_str = pdf_bytes.decode('latin-1', errors='ignore')
    cmaps = {}
    stream_matches = list(re.finditer(r'(\d+)\s+0\s+obj\s*<<([^>]*)>>\s*stream', ascii_str))

    for m in stream_matches:
        obj_num = int(m.group(1))
        s_start = m.end()
        if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 13: s_start += 1
        if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 10: s_start += 1
        end_idx = ascii_str.find("endstream", s_start)
        if end_idx > s_start:
            s_bytes = pdf_bytes[s_start:end_idx]
            dec_bytes = decompress_stream(s_bytes)
            if dec_bytes:
                try:
                    dec_text = dec_bytes.decode('utf-8', errors='ignore')
                    if "beginbfrange" in dec_text or "beginbfchar" in dec_text:
                        cmaps[obj_num] = parse_cmap_clean(dec_bytes)
                except Exception:
                    pass

    font_to_cmap = {}
    for fm in re.finditer(r'(\d+)\s+0\s+obj\s*<<[^>]*?/ToUnicode\s+(\d+)\s+0\s+R', ascii_str):
        f_obj = int(fm.group(1))
        c_obj = int(fm.group(2))
        if c_obj in cmaps:
            font_to_cmap[f_obj] = cmaps[c_obj]

    rname_to_cmap = {}
    for rm in re.finditer(r'/([A-Za-z0-9_]+)\s+(\d+)\s+0\s+R', ascii_str):
        r_name = rm.group(1)
        f_obj = int(rm.group(2))
        if f_obj in font_to_cmap:
            rname_to_cmap[r_name] = font_to_cmap[f_obj]

    decoded_pages = []
    for m in sorted(stream_matches, key=lambda x: int(x.group(1))):
        s_start = m.end()
        if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 13: s_start += 1
        if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 10: s_start += 1
        end_idx = ascii_str.find("endstream", s_start)
        if end_idx > s_start:
            s_bytes = pdf_bytes[s_start:end_idx]
            dec_bytes = decompress_stream(s_bytes)
            if not dec_bytes: continue
            content_str = dec_bytes.decode('latin-1', errors='ignore')
            if "BT" in content_str and "ET" in content_str:
                cur_cmap = None
                page_text = ""
                for line in re.split(r'[\r\n]+', content_str):
                    tf_m = re.search(r'/([A-Za-z0-9_]+)\s+[\d\.]+\s+Tf', line)
                    if tf_m and tf_m.group(1) in rname_to_cmap:
                        cur_cmap = rname_to_cmap[tf_m.group(1)]

                    tj_arr = re.search(r'\[(.*)\]\s*TJ', line)
                    tj_single = re.search(r'\(((?:\\.|[^\\)])*)\)\s*Tj', line) if not tj_arr else None
                    if tj_arr or tj_single:
                        if tj_arr:
                            raw_arr = tj_arr.group(1)
                            str_matches = [sm.group(1) for sm in re.finditer(r'\(((?:\\.|[^\\)])*)\)', raw_arr)]
                        else:
                            str_matches = [tj_single.group(1)]
                        decoded_str = ""
                        for sm in str_matches:
                            val = re.sub(r'\\([0-7]{1,3})', lambda m_oct: chr(int(m_oct.group(1), 8)), sm)
                            val = val.replace(r'\n', '\n').replace(r'\r', '\r').replace(r'\t', '\t').replace(r'\b', '\b').replace(r'\f', '\f').replace(r'\(', '(').replace(r'\)', ')').replace(r'\\', '\\')
                            for ch in val:
                                b_code = ord(ch)
                                if cur_cmap and b_code in cur_cmap:
                                    decoded_str += cur_cmap[b_code]
                                else:
                                    decoded_str += ch
                        if decoded_str.strip():
                            page_text += decoded_str + " "
                    if "Tm" in line or "Td" in line or "T*" in line:
                        page_text += "\n"
                decoded_pages.append(page_text)
    return "\n=== PAGE ===\n".join(decoded_pages)

def unpack_numbers(text):
    res = text
    for _ in range(3):
        res = re.sub(r"(\d)\s+'(\d)", r"\1'\2", res)
        res = re.sub(r"(\d+')\s+(\d)", r"\1\2", res)
        res = re.sub(r"(\d+'\d)\s+(\d)", r"\1\2", res)
        res = re.sub(r"(\d+'\d{2})\s+(\.\d{3})", r"\1\2", res)
        res = re.sub(r"(?<!\d)(\d)\s+(\d\.\d{3}\b)", r"\1\2", res)
        res = re.sub(r"\b(\d{2})\s+(\.\d{3}\b)", r"\1\2", res)
    res = re.sub(r"(\d)\s+'(\d{2}\.\d{3})", r"\1'\2", res)
    for _ in range(4):
        res = re.sub(r'(\b\d{2,3}\.\d{1})(\d{2}\.\d{3}\b)', r'\1 \2', res)
        res = re.sub(r'(\d{2}\.\d{3})(?=[A-Za-z0-9])', r'\1 ', res)
        res = re.sub(r'([A-Za-z])(\d{2}\.\d{3})', r'\1 \2', res)
        res = re.sub(r'(\d+\'\d{2}\.\d{3})(?=[A-Za-z0-9])', r'\1 ', res)
    return res

def parse_sector_val(s):
    m = re.match(r"^(\d+)'(\d{2}\.\d{3})$", s)
    if m:
        return round(int(m.group(1)) * 60.0 + float(m.group(2)), 3)
    try:
        return round(float(s), 3)
    except Exception:
        return 0.0

def compute_lap_chart_from_sectors(sectors_dict, total_laps):
    if not sectors_dict or total_laps <= 0:
        return None
    actual_max = max((max((l.get('lap', 0) for l in laps), default=0) for laps in sectors_dict.values() if laps), default=0)
    if 0 < actual_max < total_laps:
        total_laps = actual_max
    def parse_t(s):
        m = re.match(r"^(\d+)'(\d+\.\d+)$", str(s).strip())
        return int(m.group(1))*60 + float(m.group(2)) if m else None

    rider_cum = {}
    for r, laps in sectors_dict.items():
        cum = 0.0
        active = True
        arr = []
        for ln in range(1, total_laps + 1):
            lm = next((l for l in laps if l.get('lap') == ln), None)
            sec = parse_t(lm.get('time')) if lm else None
            if sec and sec > 0 and active:
                cum += sec
                arr.append(round(cum, 3))
            else:
                active = False
                arr.append(None)
        rider_cum[r] = arr

    chart_riders = {r: [None] * total_laps for r in sectors_dict}
    for lap_idx in range(total_laps):
        active = []
        for r, arr in rider_cum.items():
            if arr[lap_idx] is not None:
                active.append((r, arr[lap_idx]))
        active.sort(key=lambda x: x[1])
        for pos, (r, _) in enumerate(active, 1):
            chart_riders[r][lap_idx] = pos
    return {"totalLaps": total_laps, "riders": chart_riders}

def extract_sectors_from_pdf(pdf_bytes, max_laps):
    raw_text = parse_dorna_analysis_pdf(pdf_bytes)
    clean = re.sub(r'(?s)Page\s+\d+\s+of\b(?:(?!Page\s+\d+\s+of\b).){0,600}?(?:Fastest Lap:|© MotoGP[^\n]*)', '', raw_text)
    clean = re.sub(r'(?m)^Official MotoGP Timing.*$', '', clean)
    clean = re.sub(r'(?m)^These data/results.*$', '', clean)
    clean = clean.replace('=== PAGE ===', '')

    pat = r'(?m)[A-Z]{3}\s*\r?\n([^\r\n]+)\s*\r?\n(?:\d+(?:st|nd|rd|th|t\\)|NC|unfinished)'
    matches = list(re.finditer(pat, clean))
    result = {}

    for i, m in enumerate(matches):
        raw_name = m.group(1).strip()
        canonical_name = normalize_rider_name(raw_name)
        start_idx = m.end()
        end_idx = matches[i+1].start() if i + 1 < len(matches) else len(clean)
        raw_block = clean[start_idx:end_idx]

        rider_max = max_laps
        tl_m = re.search(r'Total\s+laps\s*=\s*(\d+)', raw_block)
        if tl_m:
            rider_max = min(max_laps, int(tl_m.group(1)))
        if rider_max <= 0:
            continue

        block = unpack_numbers(raw_block)
        l_matches = list(re.finditer(r"(\d+'\d{2}\.\d{3})", block))
        laps = []
        lap_num = 1

        for j, lm in enumerate(l_matches):
            if lap_num > rider_max: break
            lap_time = lm.group(1)
            sub_start = lm.end()
            sub_end = l_matches[j+1].start() if j + 1 < len(l_matches) else len(block)
            sub_block = block[sub_start:sub_end]
            s_toks = re.findall(r"(?:\d'\d{2}\.\d{3}|\b\d{2}\.\d{3}\b)", sub_block)
            spd_toks = re.findall(r'\b[123]\d{2}\.\d\b', sub_block)

            if len(s_toks) >= 1:
                if len(s_toks) >= 4:
                    t1_v = parse_sector_val(s_toks[0])
                    t2_v = parse_sector_val(s_toks[1])
                    t3_v = parse_sector_val(s_toks[2])
                    t4_v = parse_sector_val(s_toks[3])
                    tot_sec = parse_sector_val(lap_time)
                    diff_sec = round(tot_sec - (t1_v + t2_v + t3_v + t4_v), 3)
                    if diff_sec > 0.05:
                        t1_v = round(t1_v + diff_sec, 3)
                else:
                    tot_sec = parse_sector_val(lap_time)
                    t1_v = parse_sector_val(s_toks[0]) if len(s_toks) >= 1 else 0.0
                    t2_v = parse_sector_val(s_toks[1]) if len(s_toks) >= 2 else 0.0
                    t3_v = parse_sector_val(s_toks[2]) if len(s_toks) >= 3 else 0.0
                    rem = max(0.0, round(tot_sec - (t1_v + t2_v + t3_v), 3))
                    if len(s_toks) == 3:
                        t4_v = rem
                    elif len(s_toks) == 2:
                        t3_v = round(rem / 2.0, 3)
                        t4_v = round(rem - t3_v, 3)
                    else:
                        t2_v = round(rem / 3.0, 3)
                        t3_v = t2_v
                        t4_v = round(rem - t2_v - t3_v, 3)

                laps.append({
                    "lap": lap_num,
                    "time": lap_time,
                    "t1": t1_v,
                    "t2": t2_v,
                    "t3": t3_v,
                    "t4": t4_v,
                    "speed": float(spd_toks[0]) if spd_toks else 300.0
                })
                lap_num += 1

        if laps:
            result[canonical_name] = laps
    return result

def extract_lap_chart_from_pdf(pdf_bytes):
    ascii_str = pdf_bytes.decode('latin-1', errors='ignore')
    
    def get_stream(obj_num):
        m = re.search(rf'(?m)^{obj_num}\s+0\s+obj[\s\S]*?stream', ascii_str)
        if m:
            s_start = m.end()
            if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 13: s_start += 1
            if s_start < len(pdf_bytes) and pdf_bytes[s_start] == 10: s_start += 1
            end_idx = ascii_str.find("endstream", s_start)
            if end_idx > s_start:
                return decompress_stream(pdf_bytes[s_start:end_idx])
        return None

    f_to_cmap = {}
    for fm in re.finditer(r'(\d+)\s+0\s+obj[\r\n\s]+<<((?:(?!endobj)[\s\S])*?)/ToUnicode\s+(\d+)\s+0\s+R', ascii_str):
        f_num = int(fm.group(1))
        c_num = int(fm.group(3))
        f_to_cmap[f_num] = parse_cmap_clean(get_stream(c_num))

    r_to_cmap = {}
    for ro in re.finditer(r'(\d+)\s+0\s+obj[\r\n\s]+<<((?:(?!endobj)[\s\S])*?)>>[\r\n\s]*endobj', ascii_str):
        r_dict = ro.group(2)
        for fr in re.finditer(r'/([A-Za-z0-9_]+)\s*(\d+)\s+0\s+R', r_dict):
            r_name = fr.group(1)
            f_num = int(fr.group(2))
            if f_num in f_to_cmap:
                r_to_cmap[r_name] = f_to_cmap[f_num]

    m_cont = re.search(r'/Contents\s+(\d+)\s+0\s+R', ascii_str)
    c_obj = int(m_cont.group(1)) if m_cont else 5
    raw_bytes = get_stream(c_obj)
    if not raw_bytes: return {"totalLaps": 0, "riders": {}}

    content_str = raw_bytes.decode('latin-1', errors='ignore')
    cells = []
    cur_x, cur_y = 0.0, 0.0
    cur_font = ""

    def decode_pdf_str(inner_str, cmap):
        s_oct = re.sub(r'\\([0-7]{1,3})', lambda m_o: chr(int(m_o.group(1), 8)), inner_str)
        s_oct = s_oct.replace(r'\n', '\n').replace(r'\r', '\r').replace(r'\t', '\t').replace(r'\(', '(').replace(r'\)', ')').replace(r'\\', '\\')
        out = ""
        for ch in s_oct:
            b_c = ord(ch)
            out += cmap.get(b_c, ch)
        return out

    for line in re.split(r'[\r\n]+', content_str):
        tf_m = re.search(r'/([A-Za-z0-9_]+)\s+[\d\.]+\s+Tf', line)
        if tf_m:
            cur_font = tf_m.group(1)

        tm_m = re.search(r'([\d\.\-]+)\s+([\d\.\-]+)\s+([\d\.\-]+)\s+([\d\.\-]+)\s+([\d\.\-]+)\s+([\d\.\-]+)\s+Tm', line)
        if tm_m:
            cur_x = float(tm_m.group(5))
            cur_y = float(tm_m.group(6))

        td_m = re.search(r'([\d\.\-]+)\s+([\d\.\-]+)\s+Td', line)
        if td_m:
            cur_x += float(td_m.group(1))
            cur_y += float(td_m.group(2))

        tj_arr_m = re.search(r'\[(.*)\]\s*TJ', line)
        if tj_arr_m:
            arr_str = tj_arr_m.group(1)
            cmap = r_to_cmap.get(cur_font, {})
            col_x = cur_x
            cur_text = ""
            for tok_m in re.finditer(r'\((?:\\.|[^\\\)])*\)|[\d\.\-]+', arr_str):
                tv = tok_m.group(0)
                if tv.startswith('('):
                    cur_text += decode_pdf_str(tv[1:-1], cmap)
                else:
                    try:
                        kern = float(tv)
                        if kern < -400.0:
                            if cur_text.strip():
                                cells.append({"x": round(col_x, 2), "y": round(cur_y, 2), "text": cur_text.strip()})
                            cur_text = ""
                            col_x += 15.0
                    except Exception:
                        pass
            if cur_text.strip():
                cells.append({"x": round(col_x, 2), "y": round(cur_y, 2), "text": cur_text.strip()})
        else:
            tj_single_m = re.search(r'\((.*)\)\s*Tj', line)
            if tj_single_m:
                cmap = r_to_cmap.get(cur_font, {})
                cur_text = decode_pdf_str(tj_single_m.group(1), cmap).strip()
                if cur_text:
                    cells.append({"x": round(cur_x, 2), "y": round(cur_y, 2), "text": cur_text})

    lap_lbls = sorted(
        [c for c in cells if 25 <= c["x"] < 56 and 110 <= c["y"] <= 665 and re.match(r'^\d{1,2}$', c["text"])],
        key=lambda c: c["y"],
        reverse=True
    )

    lap_rows = []
    expected_lap = 1
    for ll in lap_lbls:
        l_num = int(ll["text"])
        if l_num == expected_lap:
            lap_rows.append({"lap": l_num, "y": ll["y"], "cells": []})
            expected_lap += 1

    rider_cells = [c for c in cells if 56 <= c["x"] <= 450 and 110 <= c["y"] <= 665 and re.match(r'^\d{1,2}$', c["text"])]
    for rc in rider_cells:
        best_row = None
        best_dist = 999.0
        for lr in lap_rows:
            d = abs(rc["y"] - lr["y"])
            if d < best_dist:
                best_dist = d
                best_row = lr
        if best_row is not None and best_dist <= 8.0:
            best_row["cells"].append(rc)

    grid_row = []
    for c in cells:
        if 56 <= c["x"] <= 450 and 668 <= c["y"] <= 695 and re.match(r'^\d{1,2}$', c["text"]):
            grid_row.append(c)
    grid_row.sort(key=lambda c: c["x"])

    rider_laps = {}
    for g in grid_row:
        r_num = int(g["text"])
        r_name = FULL_NUM_TO_RIDER.get(r_num)
        if r_name and r_name not in rider_laps:
            rider_laps[r_name] = [None] * len(lap_rows)

    for idx_r, lr in enumerate(lap_rows):
        row_cells = sorted(lr["cells"], key=lambda c: c["x"])
        for pos_idx, cell in enumerate(row_cells):
            r_num = int(cell["text"])
            r_name = FULL_NUM_TO_RIDER.get(r_num)
            if r_name:
                if r_name not in rider_laps:
                    rider_laps[r_name] = [None] * len(lap_rows)
                rider_laps[r_name][idx_r] = pos_idx + 1

    total_laps = len(lap_rows)
    if total_laps == 0 or not rider_laps:
        return None
    return {"totalLaps": total_laps, "riders": rider_laps}

def find_matching_object(text, search_key):
    """
    Finds '"{search_key}": {' and returns (full_start, full_end, parsed_dict_or_raw)
    using depth-balanced brace matching within `text`.
    """
    pattern = rf'"{search_key}"\s*:\s*\{{'
    m = re.search(pattern, text)
    if not m:
        return None, None, None
    full_start = m.start()
    brace_start = text.find('{', full_start)

    depth = 0
    in_string = False
    escape = False
    full_end = None

    for i in range(brace_start, len(text)):
        ch = text[i]
        if escape:
            escape = False
            continue
        if ch == '\\':
            if in_string:
                escape = True
            continue
        if ch == '"':
            in_string = not in_string
            continue
        if not in_string:
            if ch == '{':
                depth += 1
            elif ch == '}':
                depth -= 1
                if depth == 0:
                    full_end = i + 1
                    break

    if full_end is None:
        return None, None, None

    json_str = text[brace_start:full_end]
    parsed = None
    try:
        parsed = json.loads(json_str)
    except Exception:
        pass

    return full_start, full_end, parsed

SHORT_TO_CAL_NAME = {
    'THA': 'Thailand', 'BRA': 'Brazil', 'USA': 'USA', 'SPA': 'Spain',
    'FRA': 'France', 'CAT': 'Catalonia', 'ITA': 'Italy', 'HUN': 'Hungary',
    'CZE': 'Czechia', 'NED': 'Netherlands', 'GER': 'Germany', 'GBR': 'Great Britain',
    'ARA': 'Aragon', 'RSM': 'San Marino', 'AUT': 'Austria', 'JPN': 'Japan',
    'INA': 'Indonesia', 'AUS': 'Australia', 'MAL': 'Malaysia', 'QAT': 'Qatar',
    'POR': 'Portugal', 'VAL': 'Valencia'
}

def get_track_cond(sess):
    if not sess:
        return None
    if sess.get('status') == 'CANCELLED':
        return 'Cancelled'
    if sess.get('status') != 'FINISHED':
        return None
    cond = sess.get('condition')
    if isinstance(cond, dict):
        track = str(cond.get('track') or '').strip()
        if track:
            return 'Wet' if 'wet' in track.lower() else 'Dry'
    return 'Dry'

def update_file_calendar_weather(file_path, cal_name, weather_str, cat_section=None):
    if not os.path.exists(file_path):
        return
    with open(file_path, "r", encoding="utf-8") as f:
        content = f.read()

    if cat_section:
        sec_match = re.search(rf"({re.escape(cat_section)}\s*:\s*\[[\s\S]*?\n\s*\])", content)
        if not sec_match:
            return
        sec_start, sec_end = sec_match.start(1), sec_match.end(1)
        target_slice = content[sec_start:sec_end]
    else:
        sec_start, sec_end = 0, len(content)
        target_slice = content

    # Preserve multi-part race weather (e.g. RACE1: Dry RACE2: Dry)
    if weather_str.startswith('RACE:') and re.search(rf"name:\s*'{cal_name}'[^\}}]*weather:\s*'RACE1:", target_slice):
        return

    # Check if weather is already present with the desired string
    if re.search(rf"name:\s*'{cal_name}'[^\}}]*weather:\s*'{re.escape(weather_str)}'", target_slice):
        return

    # If weather is already present with a partial string (e.g. SPR only), update it
    if re.search(rf"name:\s*'{cal_name}'[^\}}]*weather:\s*'[^']*'", target_slice):
        new_slice = re.sub(rf"(name:\s*'{cal_name}'[^\}}]*weather:\s*)'[^']*'", rf"\1'{weather_str}'", target_slice)
    else:
        # Append weather
        new_slice = re.sub(rf"(name:\s*'{cal_name}',\s*date:\s*'[^']+')(?!\s*,\s*weather:)(\s*\}})", rf"\1, weather: '{weather_str}'\2", target_slice)

    if new_slice == target_slice:
        return

    content = content[:sec_start] + new_slice + content[sec_end:]
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(content)
    sec_info = f" [{cat_section}]" if cat_section else ""
    print(f"✓ Aggiornato meteo calendario per {cal_name}{sec_info} in {file_path}: {weather_str}")

# --- MAIN AUTOMATION FUNCTION ---

def main():
    event_html_path = "js/motogp_event_data.js"
    if not os.path.exists(event_html_path):
        print(f"File {event_html_path} non trovato.")
        return

    with open(event_html_path, "r", encoding="utf-8") as f:
        html_content = f.read()

    orig_len = len(html_content)

    events_url = f"https://api.motogp.pulselive.com/motogp/v1/results/events?seasonUuid={SEASON_2026}&categoryUuid={CAT_MOTOGP}"
    try:
        events = http_get(events_url)
    except Exception as e:
        print(f"Errore caricamento lista eventi: {e}")
        return

    # Filter events: FINISHED or currently ongoing (CURRENT, ONGOING, RUNNING, LIVE, IN_PROGRESS)
    relevant_events = [
        ev for ev in events
        if isinstance(ev, dict)
        and ev.get('status') in ('FINISHED', 'CURRENT', 'ONGOING', 'RUNNING', 'LIVE', 'IN_PROGRESS')
        and not str(ev.get('short_name', '')).endswith(('1', '2', '3'))
    ]

    updated = False

    for ev in relevant_events:
        short = ev.get('short_name')
        ev_id = ev.get('id')
        ev_status = ev.get('status')
        if not short or not ev_id: continue

        print(f"\n==========================================")
        print(f"Controllo evento {short} ({ev.get('name')}) [Status: {ev_status}]")

        sessions_url = f"https://api.motogp.pulselive.com/motogp/v1/results/sessions?eventUuid={ev_id}&categoryUuid={CAT_MOTOGP}"
        try:
            sessions = http_get(sessions_url)
        except Exception as e:
            print(f"Errore caricamento sessioni {short}: {e}")
            continue

        fp_sess = [s for s in sessions if s.get('type') == 'FP' and s.get('status') == 'FINISHED']
        pr_sess = next((s for s in sessions if s.get('type') == 'PR' and s.get('status') == 'FINISHED'), None)
        q_sess  = sorted([s for s in sessions if s.get('type') == 'Q' and s.get('status') == 'FINISHED'], key=lambda s: s.get('date', ''))
        spr_sess = next((s for s in sessions if s.get('type') == 'SPR' and s.get('status') == 'FINISHED'), None)
        wup_sess = next((s for s in sessions if s.get('type') == 'WUP' and s.get('status') == 'FINISHED'), None)
        rac_sessions = [s for s in sessions if str(s.get('type', '')).startswith('RAC') and s.get('status') == 'FINISHED']
        rac_sess = rac_sessions[-1] if rac_sessions else None

        fp1 = format_class(fp_sess[0]['id']) if len(fp_sess) >= 1 else []
        pr  = format_class(pr_sess['id']) if pr_sess else []
        fp2 = format_class(fp_sess[1]['id']) if len(fp_sess) >= 2 else []

        q1_sess = q_sess[0] if len(q_sess) >= 1 else None
        q2_sess = q_sess[1] if len(q_sess) >= 2 else None

        q1 = format_class(q1_sess['id']) if q1_sess else []
        q2 = format_class(q2_sess['id']) if q2_sess else []
        spr = format_class(spr_sess['id']) if spr_sess else []
        wup = format_class(wup_sess['id']) if wup_sess else []
        rac = format_class(rac_sess['id']) if rac_sess else []

        # Build grid if Q1 & Q2 are available
        grid = []
        if q2:
            promoted = set()
            if len(q1) >= 2:
                promoted.add(q1[0]['rider'])
                promoted.add(q1[1]['rider'])
            p = 1
            for r in q2:
                grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                p += 1
            for r in q1:
                if r['rider'] not in promoted:
                    grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                    p += 1

        # 1. Update STATIC_EVENT_DATA using bounded brace matching
        idx_s_start = html_content.find('const STATIC_EVENT_DATA = {')
        idx_s_end = html_content.find('// END_STATIC_EVENT_DATA', idx_s_start) if idx_s_start != -1 else -1

        if idx_s_start != -1 and idx_s_end != -1:
            s_slice = html_content[idx_s_start:idx_s_end]
            s_start, s_end, s_parsed = find_matching_object(s_slice, short)

            if s_start is not None and s_end is not None:
                existing = s_parsed if isinstance(s_parsed, dict) else {}
                has_fp1 = bool(existing.get("fp1") and isinstance(existing["fp1"], list) and len(existing["fp1"]) > 0)
                has_pr  = bool(existing.get("pr") and isinstance(existing["pr"], list) and len(existing["pr"]) > 0)
                has_fp2 = bool(existing.get("fp2") and isinstance(existing["fp2"], list) and len(existing["fp2"]) > 0)
                has_q1  = bool(existing.get("q1") and isinstance(existing["q1"], list) and len(existing["q1"]) > 0)
                has_q2  = bool(existing.get("q2") and isinstance(existing["q2"], list) and len(existing["q2"]) > 0)
                has_spr = bool(existing.get("sprint") and isinstance(existing["sprint"], list) and len(existing["sprint"]) > 0)
                has_wup = bool(existing.get("wup") and isinstance(existing["wup"], list) and len(existing["wup"]) > 0)
                has_race = bool(existing.get("race") and isinstance(existing["race"], list) and len(existing["race"]) > 0 and any((r.get("pts") or 0) > 0 for r in existing["race"]))

                needs_update = False
                if not has_fp1 and fp1:
                    needs_update = True
                elif not has_pr and pr:
                    needs_update = True
                elif not has_fp2 and fp2:
                    needs_update = True
                elif not has_q1 and q1:
                    needs_update = True
                elif not has_q2 and q2:
                    needs_update = True
                elif not has_spr and spr:
                    needs_update = True
                elif not has_wup and wup:
                    needs_update = True
                elif not has_race and rac:
                    needs_update = True

                if needs_update:
                    static_obj = {
                        "fp1": fp1 if fp1 else (existing.get("fp1") if isinstance(existing.get("fp1"), list) else []),
                        "pr": pr if pr else (existing.get("pr") if isinstance(existing.get("pr"), list) else []),
                        "fp2": fp2 if fp2 else (existing.get("fp2") if isinstance(existing.get("fp2"), list) else []),
                        "q1": q1 if q1 else (existing.get("q1") if isinstance(existing.get("q1"), list) else []),
                        "q2": q2 if q2 else (existing.get("q2") if isinstance(existing.get("q2"), list) else []),
                        "grid": grid if grid else (existing.get("grid") if isinstance(existing.get("grid"), list) else []),
                        "sprint": spr if spr else (existing.get("sprint") if isinstance(existing.get("sprint"), list) else []),
                        "wup": wup if wup else (existing.get("wup") if isinstance(existing.get("wup"), list) else []),
                        "race": rac if rac else (existing.get("race") if isinstance(existing.get("race"), list) else [])
                    }
                    static_json = json.dumps(static_obj, separators=(',', ':'))
                    new_s_entry = f'"{short}": {static_json}'
                    new_s_slice = s_slice[:s_start] + new_s_entry + s_slice[s_end:]
                    html_content = html_content[:idx_s_start] + new_s_slice + html_content[idx_s_end:]
                    updated = True
                    label = "Gara Domenica" if rac else ("Sprint Sabato" if spr else "Qualifiche")
                    print(f"✓ Aggiornato blocco {short} in STATIC_EVENT_DATA ({label})!")

        # 2. Update SESSION_WEATHER_DATA using bounded brace matching
        idx_w_start = html_content.find('const SESSION_WEATHER_DATA = {')
        idx_w_end = html_content.find('const STATIC_EVENT_DATA =', idx_w_start) if idx_w_start != -1 else -1

        if idx_w_start != -1 and idx_w_end != -1:
            w_slice = html_content[idx_w_start:idx_w_end]
            w_start, w_end, w_parsed = find_matching_object(w_slice, short)

            if w_start is not None and w_end is not None:
                raw_rac_sess = next((s for s in sessions if str(s.get('type', '')).startswith('RAC')), None)
                raw_wup_sess = next((s for s in sessions if s.get('type') == 'WUP'), None)
                weather_obj = {
                    "grid": format_cond(rac_sess or q2_sess),
                    "race": format_cond(rac_sess or raw_rac_sess),
                    "sprint": format_cond(spr_sess),
                    "fp1": format_cond(fp_sess[0] if len(fp_sess) >= 1 else None),
                    "fp2": format_cond(fp_sess[1] if len(fp_sess) >= 2 else None),
                    "wup": format_cond(wup_sess or raw_wup_sess),
                    "pr": format_cond(pr_sess),
                    "q2": format_cond(q2_sess),
                    "q1": format_cond(q1_sess)
                }
                has_w = any(isinstance(v, str) and ('°C' in v or 'Wet' in v or v == 'Cancelled') for v in weather_obj.values())
                if has_w:
                    merged_w = dict(w_parsed) if isinstance(w_parsed, dict) else weather_obj
                    for k, v in weather_obj.items():
                        if '°C' in v or 'Wet' in v or v == 'Cancelled':
                            merged_w[k] = v
                    if merged_w != w_parsed:
                        merged_w_json = json.dumps(merged_w, separators=(',', ':'))
                        new_w_entry = f'"{short}": {merged_w_json}'
                        new_w_slice = w_slice[:w_start] + new_w_entry + w_slice[w_end:]
                        html_content = html_content[:idx_w_start] + new_w_slice + html_content[idx_w_end:]
                        updated = True
                        print(f"✓ Aggiornato meteo per {short} in SESSION_WEATHER_DATA!")

        # Update calendar badges in category.html and motogp.html
        cal_name = SHORT_TO_CAL_NAME.get(short)
        if cal_name:
            raw_rac_sess = next((s for s in sessions if str(s.get('type', '')).startswith('RAC')), None)
            spr_cond = get_track_cond(spr_sess) if (spr_sess and spr) else None
            rac_cond = get_track_cond(rac_sess) if (rac_sess and rac) else (get_track_cond(raw_rac_sess) if (raw_rac_sess and raw_rac_sess.get('status') == 'CANCELLED') else None)
            if spr_cond and rac_cond:
                cal_badge = f"SPR: {spr_cond} RACE: {rac_cond}"
            elif spr_cond:
                cal_badge = f"SPR: {spr_cond}"
            elif rac_cond:
                cal_badge = f"RACE: {rac_cond}"
            else:
                cal_badge = None

            if cal_badge:
                update_file_calendar_weather("category.html", cal_name, cal_badge, cat_section="motogp")
                update_file_calendar_weather("motogp.html", cal_name, cal_badge)

        # 3. LAP CHARTS & SECTOR TELEMETRY

        # 3.1 SPRINT (Available Saturday evening)
        if spr:
            idx_spr_charts = html_content.find('const EVENT_LAP_CHARTS_DATA =')
            idx_rac_in_charts = html_content.find('"RAC":', idx_spr_charts) if idx_spr_charts != -1 else -1
            spr_chart_present = (f'"{short}":' in html_content[idx_spr_charts:idx_rac_in_charts]) if idx_rac_in_charts != -1 else False

            if not spr_chart_present:
                spr_lap_pdf_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/SPR/LapChart.pdf"
                spr_lap_bytes = download_bytes(spr_lap_pdf_url)
                spr_lap_data = extract_lap_chart_from_pdf(spr_lap_bytes) if spr_lap_bytes else None
                if not spr_lap_data and spr:
                    # Fallback: compute lap chart positions from Analysis.pdf
                    spr_ana_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/SPR/Analysis.pdf"
                    ana_bytes = download_bytes(spr_ana_url)
                    if ana_bytes:
                        win_laps = int(spr[0]['laps']) if (spr and str(spr[0].get('laps', '')).isdigit()) else 15
                        sec_dict = extract_sectors_from_pdf(ana_bytes, max_laps=win_laps)
                        if sec_dict:
                            spr_lap_data = compute_lap_chart_from_sectors(sec_dict, win_laps)
                if spr_lap_data and spr_lap_data.get("riders"):
                    spr_lap_json = json.dumps(spr_lap_data, separators=(',', ':'))
                    m_spr_c = re.search(r'"SPR":\s*\{', html_content[idx_spr_charts:idx_rac_in_charts])
                    if m_spr_c:
                        pos = idx_spr_charts + m_spr_c.end()
                        html_content = html_content[:pos] + f'\n        "{short}": ' + spr_lap_json + ',' + html_content[pos:]
                        updated = True
                        print(f"  ✓ Inserito LapChart Sprint {short} ({spr_lap_data['totalLaps']} giri)!")

            idx_spr_sec_start = html_content.find('const EVENT_SPR_LAPS_DATA =')
            idx_rac_sec_start = html_content.find('const EVENT_LAPS_DATA =')
            spr_sec_present = (f'"{short}":' in html_content[idx_spr_sec_start:idx_rac_sec_start]) if (idx_spr_sec_start != -1 and idx_rac_sec_start != -1) else False

            if not spr_sec_present:
                spr_ana_pdf_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/SPR/Analysis.pdf"
                spr_ana_bytes = download_bytes(spr_ana_pdf_url)
                if spr_ana_bytes:
                    print(f"  Estrazione Settori Sprint per {short}...")
                    spr_win_laps = int(spr[0]['laps']) if (spr and str(spr[0].get('laps', '')).isdigit()) else 15
                    spr_sectors_data = extract_sectors_from_pdf(spr_ana_bytes, max_laps=spr_win_laps)
                    if spr_sectors_data:
                        spr_sec_json = json.dumps(spr_sectors_data, separators=(',', ':'))
                        m_spr_sec = re.search(r'const EVENT_SPR_LAPS_DATA\s*=\s*\{', html_content)
                        if m_spr_sec:
                            pos = m_spr_sec.end()
                            html_content = html_content[:pos] + f'\n    "{short}": ' + spr_sec_json + ',' + html_content[pos:]
                            updated = True
                            print(f"  ✓ Inseriti Settori Sprint {short} ({len(spr_sectors_data)} piloti)!")

        # 3.2 MAIN RACE (Available Sunday evening)
        if rac:
            rac_num = rac_sess.get('number') if rac_sess else None
            rac_pdf_folders = [f"RAC{rac_num}", "RAC"] if (rac_num and int(rac_num) > 1) else ["RAC"]

            idx_rac_charts = html_content.find('"RAC":')
            idx_spr_sec = html_content.find('const EVENT_SPR_LAPS_DATA =', idx_rac_charts) if idx_rac_charts != -1 else -1
            rac_chart_present = (f'"{short}":' in html_content[idx_rac_charts:idx_spr_sec]) if idx_spr_sec != -1 else False

            if not rac_chart_present:
                rac_lap_bytes = None
                for rf in rac_pdf_folders:
                    rac_lap_pdf_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/{rf}/LapChart.pdf"
                    rac_lap_bytes = download_bytes(rac_lap_pdf_url)
                    if rac_lap_bytes:
                        break
                rac_lap_data = extract_lap_chart_from_pdf(rac_lap_bytes) if rac_lap_bytes else None
                if not rac_lap_data and rac:
                    # Fallback: compute lap chart positions from Analysis.pdf
                    for rf in rac_pdf_folders:
                        rac_ana_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/{rf}/Analysis.pdf"
                        ana_bytes = download_bytes(rac_ana_url)
                        if ana_bytes:
                            rac_win_laps = int(rac[0]['laps']) if (rac and str(rac[0].get('laps', '')).isdigit()) else 30
                            sec_dict = extract_sectors_from_pdf(ana_bytes, max_laps=rac_win_laps)
                            if sec_dict:
                                rac_lap_data = compute_lap_chart_from_sectors(sec_dict, rac_win_laps)
                                break
                if rac_lap_data and rac_lap_data.get("riders"):
                    rac_lap_json = json.dumps(rac_lap_data, separators=(',', ':'))
                    m_rac_c = re.search(r'"RAC":\s*\{', html_content[idx_rac_charts:idx_spr_sec])
                    if m_rac_c:
                        pos = idx_rac_charts + m_rac_c.end()
                        html_content = html_content[:pos] + f'\n        "{short}": ' + rac_lap_json + ',' + html_content[pos:]
                        updated = True
                        print(f"  ✓ Inserito LapChart Gara {short} ({rac_lap_data['totalLaps']} giri)!")

            idx_rac_sec = html_content.find('const EVENT_LAPS_DATA =')
            rac_sec_present = (f'"{short}":' in html_content[idx_rac_sec:]) if idx_rac_sec != -1 else False

            if not rac_sec_present:
                rac_ana_bytes = None
                for rf in rac_pdf_folders:
                    rac_ana_pdf_url = f"https://resources.motogp.com/files/results/2026/{short}/MotoGP/{rf}/Analysis.pdf"
                    rac_ana_bytes = download_bytes(rac_ana_pdf_url)
                    if rac_ana_bytes:
                        break
                if rac_ana_bytes:
                    print(f"  Estrazione Settori Gara per {short}...")
                    rac_win_laps = int(rac[0]['laps']) if (rac and str(rac[0].get('laps', '')).isdigit()) else 30
                    rac_sectors_data = extract_sectors_from_pdf(rac_ana_bytes, max_laps=rac_win_laps)
                    if rac_sectors_data:
                        rac_sec_json = json.dumps(rac_sectors_data, separators=(',', ':'))
                        m_rac_sec = re.search(r'const EVENT_LAPS_DATA\s*=\s*\{', html_content)
                        if m_rac_sec:
                            pos = m_rac_sec.end()
                            html_content = html_content[:pos] + f'\n    "{short}": ' + rac_sec_json + ',' + html_content[pos:]
                            updated = True
                            print(f"  ✓ Inseriti Settori Gara {short} ({len(rac_sectors_data)} piloti)!")

    if updated:
        # Integrity verification before writing
        if len(html_content) < orig_len * 0.95:
            raise RuntimeError(f"ABORT: html_content shrunk suspiciously from {orig_len} to {len(html_content)}")
        for req_tag in ("const SESSION_WEATHER_DATA =", "const STATIC_EVENT_DATA =", "const EVENT_LAP_CHARTS_DATA =", "const EVENT_SPR_LAPS_DATA =", "const EVENT_LAPS_DATA =", "// END_STATIC_EVENT_DATA"):
            if req_tag not in html_content:
                raise RuntimeError(f"ABORT: Missing required section '{req_tag}' in html_content")

        with open(event_html_path, "w", encoding="utf-8") as f:
            f.write(html_content)
        print("\n✓ js/motogp_event_data.js aggiornato e validato con successo!")
    else:
        print("\nNessun nuovo dato da aggiornare in js/motogp_event_data.js.")


def update_moto2():
    event_moto2_path = "js/moto2_event_data.js"
    if not os.path.exists(event_moto2_path):
        return

    with open(event_moto2_path, "r", encoding="utf-8") as f:
        html_content = f.read()

    orig_len = len(html_content)
    CAT_MOTO2 = "549640b8-fd9c-4245-acfd-60e4bc38b25c"
    events_url = f"https://api.motogp.pulselive.com/motogp/v1/results/events?seasonUuid={SEASON_2026}&categoryUuid={CAT_MOTO2}"
    try:
        events = http_get(events_url)
    except Exception as e:
        print(f"Errore caricamento lista eventi Moto2: {e}")
        return

    relevant_events = [
        ev for ev in events
        if isinstance(ev, dict)
        and ev.get('status') in ('FINISHED', 'CURRENT', 'ONGOING', 'RUNNING', 'LIVE', 'IN_PROGRESS')
        and not str(ev.get('short_name', '')).endswith(('1', '2', '3'))
    ]

    updated = False
    for ev in relevant_events:
        short = ev.get('short_name')
        ev_id = ev.get('id')
        if not short or not ev_id: continue

        sessions_url = f"https://api.motogp.pulselive.com/motogp/v1/results/sessions?eventUuid={ev_id}&categoryUuid={CAT_MOTO2}"
        try:
            sessions = http_get(sessions_url)
        except Exception as e:
            continue

        fp_sess = [s for s in sessions if s.get('type') == 'FP' and s.get('status') == 'FINISHED']
        pr_sess = next((s for s in sessions if s.get('type') == 'PR' and s.get('status') == 'FINISHED'), None)
        q_sess  = sorted([s for s in sessions if s.get('type') == 'Q' and s.get('status') == 'FINISHED'], key=lambda s: s.get('date', ''))
        rac_sessions = [s for s in sessions if str(s.get('type', '')).startswith('RAC')]
        rac_sess = next((s for s in rac_sessions if s.get('status') == 'FINISHED'), None)
        raw_rac_sess = rac_sessions[-1] if rac_sessions else None

        q1_sess = q_sess[0] if len(q_sess) >= 1 else None
        q2_sess = q_sess[1] if len(q_sess) >= 2 else None

        idx_s_start = html_content.find('const STATIC_EVENT_DATA = {')
        idx_s_end = html_content.find('const EVENT_LAP_CHARTS_DATA =', idx_s_start) if idx_s_start != -1 else -1

        existing = {}
        if idx_s_start != -1 and idx_s_end != -1:
            s_slice = html_content[idx_s_start:idx_s_end]
            s_start, s_end, s_parsed = find_matching_object(s_slice, short)
            existing = s_parsed if isinstance(s_parsed, dict) else {}
            def fmt_class_m2(sid):
                if not sid: return []
                u = f"https://api.motogp.pulselive.com/motogp/v1/results/session/{sid}/classification?categoryUuid={CAT_MOTO2}"
                try:
                    d = http_get(u)
                    res = []
                    for idx, c in enumerate(d.get('classification', []), 1):
                        res.append({
                            "pos": c.get('position', idx),
                            "rider": clean_name(c.get('rider', {}).get('full_name') if c.get('rider') else 'Rider'),
                            "laps": c.get('total_laps') if c.get('total_laps') is not None else (c.get('laps') if c.get('laps') is not None else "-"),
                            "time": c.get('time') if c.get('time') else (c.get('best_lap', {}).get('time') if c.get('best_lap') else "-"),
                            "status": c.get('status', 'INSTND'),
                            "pts": c.get('points', None)
                        })
                    return res
                except Exception:
                    return []

            has_fp1 = bool(existing.get("fp1") and len(existing["fp1"]) > 0)
            has_pr  = bool(existing.get("pr") and len(existing["pr"]) > 0)
            has_fp2 = bool(existing.get("fp2") and len(existing["fp2"]) > 0)
            has_q1  = bool(existing.get("q1") and len(existing["q1"]) > 0)
            has_q2  = bool(existing.get("q2") and len(existing["q2"]) > 0)
            has_race = bool(existing.get("race") and len(existing["race"]) > 0)

            needs_update = False
            fp1 = existing.get("fp1", [])
            pr  = existing.get("pr", [])
            fp2 = existing.get("fp2", [])
            q1  = existing.get("q1", [])
            q2  = existing.get("q2", [])
            rac = existing.get("race", [])

            if len(fp_sess) >= 1 and (not has_fp1 or not existing):
                new_fp1 = fmt_class_m2(fp_sess[0]['id'])
                if new_fp1:
                    fp1 = new_fp1
                    needs_update = True

            if pr_sess and (not has_pr or not existing):
                new_pr = fmt_class_m2(pr_sess['id'])
                if new_pr:
                    pr = new_pr
                    needs_update = True

            if len(fp_sess) >= 2 and (not has_fp2 or not existing):
                new_fp2 = fmt_class_m2(fp_sess[1]['id'])
                if new_fp2:
                    fp2 = new_fp2
                    needs_update = True

            if q1_sess and (not has_q1 or not existing):
                new_q1 = fmt_class_m2(q1_sess['id'])
                if new_q1:
                    q1 = new_q1
                    needs_update = True

            if q2_sess and (not has_q2 or not existing):
                new_q2 = fmt_class_m2(q2_sess['id'])
                if new_q2:
                    q2 = new_q2
                    needs_update = True

            if rac_sess and (not has_race or not existing):
                new_rac = fmt_class_m2(rac_sess['id'])
                if new_rac:
                    rac = new_rac
                    needs_update = True

            grid = existing.get("grid", [])
            if q2 and (not grid or len(grid) == 0):
                promoted = set(r['rider'] for r in q1[:4])
                p = 1
                new_grid = []
                for r in q2:
                    new_grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                    p += 1
                for r in q1:
                    if r['rider'] not in promoted:
                        new_grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                        p += 1
                grid = new_grid
                needs_update = True

            if needs_update or (not existing and (fp1 or pr or fp2 or q1 or q2 or rac)):
                static_obj = {
                    "fp1": fp1, "pr": pr, "fp2": fp2, "q1": q1, "q2": q2,
                    "grid": grid, "race": rac
                }
                static_json = json.dumps(static_obj, separators=(',', ':'))
                if s_start is not None and s_end is not None:
                    new_s_entry = f'"{short}": {static_json}'
                    new_s_slice = s_slice[:s_start] + new_s_entry + s_slice[s_end:]
                else:
                    m_insert = re.search(r'const STATIC_EVENT_DATA\s*=\s*\{', s_slice)
                    pos_in = m_insert.end()
                    new_s_slice = s_slice[:pos_in] + f'\n  "{short}": {static_json},' + s_slice[pos_in:]
                html_content = html_content[:idx_s_start] + new_s_slice + html_content[idx_s_end:]
                existing = static_obj
                updated = True
                print(f"✓ Aggiornato blocco {short} in STATIC_EVENT_DATA Moto2!")

        # Weather update
        idx_w_start = html_content.find('const SESSION_WEATHER_DATA = {')
        idx_w_end = html_content.find('const STATIC_EVENT_DATA =', idx_w_start) if idx_w_start != -1 else -1
        if idx_w_start != -1 and idx_w_end != -1:
            w_slice = html_content[idx_w_start:idx_w_end]
            w_start, w_end, w_parsed = find_matching_object(w_slice, short)
            weather_obj = {
                "grid": format_cond(rac_sess or q2_sess),
                "race": format_cond(rac_sess or raw_rac_sess),
                "fp1": format_cond(fp_sess[0] if len(fp_sess) >= 1 else None),
                "fp2": format_cond(fp_sess[1] if len(fp_sess) >= 2 else None),
                "pr": format_cond(pr_sess),
                "q2": format_cond(q2_sess),
                "q1": format_cond(q1_sess)
            }
            has_w = any(isinstance(v, str) and ('°C' in v or 'Wet' in v or v == 'Cancelled') for v in weather_obj.values())
            if has_w:
                merged_w = dict(w_parsed) if isinstance(w_parsed, dict) else weather_obj
                for k, v in weather_obj.items():
                    if '°C' in v or 'Wet' in v or v == 'Cancelled':
                        merged_w[k] = v
                if merged_w != w_parsed:
                    merged_w_json = json.dumps(merged_w, separators=(',', ':'))
                    if w_start is not None and w_end is not None:
                        new_w_entry = f'"{short}": {merged_w_json}'
                        new_w_slice = w_slice[:w_start] + new_w_entry + w_slice[w_end:]
                    else:
                        m_insert = re.search(r'const SESSION_WEATHER_DATA\s*=\s*\{', w_slice)
                        pos_in = m_insert.end()
                        new_w_slice = w_slice[:pos_in] + f'\n  "{short}": {merged_w_json},' + w_slice[pos_in:]
                    html_content = html_content[:idx_w_start] + new_w_slice + html_content[idx_w_end:]
                    updated = True
                    print(f"✓ Aggiornato meteo {short} in SESSION_WEATHER_DATA Moto2!")

        cal_name = SHORT_TO_CAL_NAME.get(short)
        if cal_name:
            rac_cond = get_track_cond(rac_sess) if rac_sess else (get_track_cond(raw_rac_sess) if (raw_rac_sess and raw_rac_sess.get('status') == 'CANCELLED') else None)
            if rac_cond:
                update_file_calendar_weather("category.html", cal_name, f"RACE: {rac_cond}", cat_section="moto2")

        # Lap charts & sectors from Analysis.pdf
        if rac_sess:
            idx_rac_sec = html_content.find('const EVENT_LAPS_DATA =')
            rac_sec_present = (f'"{short}":' in html_content[idx_rac_sec:]) if idx_rac_sec != -1 else False
            if not rac_sec_present:
                rf = "RAC2" if short == 'THA' else "RAC"
                ana_url = f"https://resources.motogp.com/files/results/2026/{short}/Moto2/{rf}/Analysis.pdf"
                b = download_bytes(ana_url)
                if b:
                    rac_class = existing.get("race", [])
                    win_laps = int(rac_class[0]['laps']) if (rac_class and str(rac_class[0].get('laps', '')).isdigit()) else 25
                    sec_data = extract_sectors_from_pdf(b, max_laps=win_laps)
                    if sec_data:
                        sec_json = json.dumps(sec_data, separators=(',', ':'))
                        m_sec = re.search(r'const EVENT_LAPS_DATA\s*=\s*\{', html_content)
                        if m_sec:
                            pos = m_sec.end()
                            html_content = html_content[:pos] + f'\n    "{short}": ' + sec_json + ',' + html_content[pos:]
                            updated = True
                            print(f"  ✓ Inseriti Settori Moto2 {short} ({len(sec_data)} piloti)!")

                        lap_chart = compute_lap_chart_from_sectors(sec_data, win_laps)
                        if lap_chart and lap_chart.get('riders'):
                            lap_json = json.dumps(lap_chart, separators=(',', ':'))
                            m_lc = re.search(r'"RAC":\s*\{', html_content)
                            if m_lc:
                                pos = m_lc.end()
                                html_content = html_content[:pos] + f'\n        "{short}": ' + lap_json + ',' + html_content[pos:]
                                updated = True
                                print(f"  ✓ Inserito LapChart Moto2 {short}!")

    if updated:
        if len(html_content) < orig_len * 0.95:
            raise RuntimeError(f"ABORT: html_content shrunk suspiciously from {orig_len} to {len(html_content)}")
        for req_tag in ("const SESSION_WEATHER_DATA =", "const STATIC_EVENT_DATA =", "const EVENT_LAP_CHARTS_DATA =", "const EVENT_LAPS_DATA =", "// END_STATIC_EVENT_DATA"):
            if req_tag not in html_content:
                raise RuntimeError(f"ABORT: Missing required section '{req_tag}' in js/moto2_event_data.js")

        with open(event_moto2_path, "w", encoding="utf-8") as f:
            f.write(html_content)
        print("\n✓ js/moto2_event_data.js aggiornato e validato con successo!")
    else:
        print("\nNessun nuovo dato da aggiornare in js/moto2_event_data.js.")



def update_moto3():
    event_moto3_path = "js/moto3_event_data.js"
    if not os.path.exists(event_moto3_path):
        return

    with open(event_moto3_path, "r", encoding="utf-8") as f:
        html_content = f.read()

    orig_len = len(html_content)
    CAT_MOTO3 = "954f7e65-2ef2-4423-b949-4961cc603e45"
    events_url = f"https://api.motogp.pulselive.com/motogp/v1/results/events?seasonUuid={SEASON_2026}&categoryUuid={CAT_MOTO3}"
    try:
        events = http_get(events_url)
    except Exception as e:
        print(f"Errore caricamento lista eventi Moto3: {e}")
        return

    relevant_events = [
        ev for ev in events
        if isinstance(ev, dict)
        and ev.get('status') in ('FINISHED', 'CURRENT', 'ONGOING', 'RUNNING', 'LIVE', 'IN_PROGRESS')
        and not str(ev.get('short_name', '')).endswith(('1', '2', '3'))
    ]

    updated = False
    for ev in relevant_events:
        short = ev.get('short_name')
        ev_id = ev.get('id')
        if not short or not ev_id: continue

        sessions_url = f"https://api.motogp.pulselive.com/motogp/v1/results/sessions?eventUuid={ev_id}&categoryUuid={CAT_MOTO3}"
        try:
            sessions = http_get(sessions_url)
        except Exception as e:
            continue

        fp_sess = [s for s in sessions if s.get('type') == 'FP' and s.get('status') == 'FINISHED']
        pr_sess = next((s for s in sessions if s.get('type') == 'PR' and s.get('status') == 'FINISHED'), None)
        q_sess  = sorted([s for s in sessions if s.get('type') == 'Q' and s.get('status') == 'FINISHED'], key=lambda s: s.get('date', ''))
        rac_sessions = [s for s in sessions if str(s.get('type', '')).startswith('RAC')]
        rac_sess = next((s for s in reversed(rac_sessions) if s.get('status') == 'FINISHED'), None)
        raw_rac_sess = rac_sessions[-1] if rac_sessions else None

        q1_sess = q_sess[0] if len(q_sess) >= 1 else None
        q2_sess = q_sess[1] if len(q_sess) >= 2 else None

        idx_s_start = html_content.find('const STATIC_EVENT_DATA = {')
        idx_s_end = html_content.find('const EVENT_LAP_CHARTS_DATA =', idx_s_start) if idx_s_start != -1 else -1

        existing = {}
        if idx_s_start != -1 and idx_s_end != -1:
            s_slice = html_content[idx_s_start:idx_s_end]
            s_start, s_end, s_parsed = find_matching_object(s_slice, short)
            existing = s_parsed if isinstance(s_parsed, dict) else {}
            def fmt_class_m3(sid):
                if not sid: return []
                u = f"https://api.motogp.pulselive.com/motogp/v1/results/session/{sid}/classification?categoryUuid={CAT_MOTO3}"
                try:
                    d = http_get(u)
                    res = []
                    for idx, c in enumerate(d.get('classification', []), 1):
                        res.append({
                            "pos": c.get('position', idx),
                            "rider": clean_name(c.get('rider', {}).get('full_name') if c.get('rider') else 'Rider'),
                            "laps": c.get('total_laps') if c.get('total_laps') is not None else (c.get('laps') if c.get('laps') is not None else "-"),
                            "time": c.get('time') if c.get('time') else (c.get('best_lap', {}).get('time') if c.get('best_lap') else "-"),
                            "status": c.get('status', 'INSTND'),
                            "pts": c.get('points', None)
                        })
                    return res
                except Exception:
                    return []

            has_fp1 = bool(existing.get("fp1") and len(existing["fp1"]) > 0)
            has_pr  = bool(existing.get("pr") and len(existing["pr"]) > 0)
            has_fp2 = bool(existing.get("fp2") and len(existing["fp2"]) > 0)
            has_q1  = bool(existing.get("q1") and len(existing["q1"]) > 0)
            has_q2  = bool(existing.get("q2") and len(existing["q2"]) > 0)
            has_race = bool(existing.get("race") and len(existing["race"]) > 0)

            needs_update = False
            fp1 = existing.get("fp1", [])
            pr  = existing.get("pr", [])
            fp2 = existing.get("fp2", [])
            q1  = existing.get("q1", [])
            q2  = existing.get("q2", [])
            rac = existing.get("race", [])

            if len(fp_sess) >= 1 and (not has_fp1 or not existing):
                new_fp1 = fmt_class_m3(fp_sess[0]['id'])
                if new_fp1:
                    fp1 = new_fp1
                    needs_update = True

            if pr_sess and (not has_pr or not existing):
                new_pr = fmt_class_m3(pr_sess['id'])
                if new_pr:
                    pr = new_pr
                    needs_update = True

            if len(fp_sess) >= 2 and (not has_fp2 or not existing):
                new_fp2 = fmt_class_m3(fp_sess[1]['id'])
                if new_fp2:
                    fp2 = new_fp2
                    needs_update = True

            if q1_sess and (not has_q1 or not existing):
                new_q1 = fmt_class_m3(q1_sess['id'])
                if new_q1:
                    q1 = new_q1
                    needs_update = True

            if q2_sess and (not has_q2 or not existing):
                new_q2 = fmt_class_m3(q2_sess['id'])
                if new_q2:
                    q2 = new_q2
                    needs_update = True

            if rac_sess and (not has_race or not existing):
                new_rac = fmt_class_m3(rac_sess['id'])
                if new_rac:
                    rac = new_rac
                    needs_update = True

            grid = existing.get("grid", [])
            if q2 and (not grid or len(grid) == 0):
                promoted = set(r['rider'] for r in q1[:4])
                p = 1
                new_grid = []
                for r in q2:
                    new_grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                    p += 1
                for r in q1:
                    if r['rider'] not in promoted:
                        new_grid.append({"pos": p, "rider": r['rider'], "laps": r['laps'], "time": r['time'], "status": "INSTND", "pts": None})
                        p += 1
                grid = new_grid
                needs_update = True

            if needs_update or (not existing and (fp1 or pr or fp2 or q1 or q2 or rac)):
                static_obj = {
                    "fp1": fp1, "pr": pr, "fp2": fp2, "q1": q1, "q2": q2,
                    "grid": grid, "race": rac
                }
                static_json = json.dumps(static_obj, separators=(',', ':'))
                if s_start is not None and s_end is not None:
                    new_s_entry = f'"{short}": {static_json}'
                    new_s_slice = s_slice[:s_start] + new_s_entry + s_slice[s_end:]
                else:
                    m_insert = re.search(r'const STATIC_EVENT_DATA\s*=\s*\{', s_slice)
                    pos_in = m_insert.end()
                    new_s_slice = s_slice[:pos_in] + f'\n  "{short}": {static_json},' + s_slice[pos_in:]
                html_content = html_content[:idx_s_start] + new_s_slice + html_content[idx_s_end:]
                existing = static_obj
                updated = True
                print(f"✓ Inseriti risultati {short} in STATIC_EVENT_DATA Moto3!")

        # Weather
        idx_w_start = html_content.find('const SESSION_WEATHER_DATA = {')
        idx_w_end = html_content.find('const STATIC_EVENT_DATA =', idx_w_start) if idx_w_start != -1 else -1

        if idx_w_start != -1 and idx_w_end != -1:
            w_slice = html_content[idx_w_start:idx_w_end]
            w_start, w_end, w_parsed = find_matching_object(w_slice, short)
            weather_obj = {
                "grid": format_cond(rac_sess or q2_sess),
                "race": format_cond(rac_sess or raw_rac_sess),
                "fp1": format_cond(fp_sess[0] if len(fp_sess) >= 1 else None),
                "fp2": format_cond(fp_sess[1] if len(fp_sess) >= 2 else None),
                "pr": format_cond(pr_sess),
                "q2": format_cond(q2_sess),
                "q1": format_cond(q1_sess)
            }
            has_w = any(isinstance(v, str) and ('°C' in v or 'Wet' in v or v == 'Cancelled') for v in weather_obj.values())
            if has_w:
                merged_w = dict(w_parsed) if isinstance(w_parsed, dict) else weather_obj
                for k, v in weather_obj.items():
                    if '°C' in v or 'Wet' in v or v == 'Cancelled':
                        merged_w[k] = v
                if merged_w != w_parsed:
                    merged_w_json = json.dumps(merged_w, separators=(',', ':'))
                    if w_start is not None and w_end is not None:
                        new_w_entry = f'"{short}": {merged_w_json}'
                        new_w_slice = w_slice[:w_start] + new_w_entry + w_slice[w_end:]
                    else:
                        m_insert = re.search(r'const SESSION_WEATHER_DATA\s*=\s*\{', w_slice)
                        pos_in = m_insert.end()
                        new_w_slice = w_slice[:pos_in] + f'\n  "{short}": {merged_w_json},' + w_slice[pos_in:]
                    html_content = html_content[:idx_w_start] + new_w_slice + html_content[idx_w_end:]
                    updated = True
                    print(f"✓ Aggiornato meteo {short} in SESSION_WEATHER_DATA Moto3!")

        cal_name = SHORT_TO_CAL_NAME.get(short)
        if cal_name:
            rac_cond = get_track_cond(rac_sess) if rac_sess else (get_track_cond(raw_rac_sess) if (raw_rac_sess and raw_rac_sess.get('status') == 'CANCELLED') else None)
            if rac_cond:
                update_file_calendar_weather("category.html", cal_name, f"RACE: {rac_cond}", cat_section="moto3")

        # Lap charts & sectors from Analysis.pdf
        if rac_sess:
            idx_rac_sec = html_content.find('const EVENT_LAPS_DATA =')
            rac_sec_present = (f'"{short}":' in html_content[idx_rac_sec:]) if idx_rac_sec != -1 else False
            if not rac_sec_present:
                rf = "RAC2" if short == 'BRA' else "RAC"
                ana_url = f"https://resources.motogp.com/files/results/2026/{short}/Moto3/{rf}/Analysis.pdf"
                b = download_bytes(ana_url)
                if b:
                    rac_class = existing.get("race", [])
                    win_laps = int(rac_class[0]['laps']) if (rac_class and str(rac_class[0].get('laps', '')).isdigit()) else 19
                    sec_data = extract_sectors_from_pdf(b, max_laps=win_laps)
                    if sec_data:
                        sec_json = json.dumps(sec_data, separators=(',', ':'))
                        m_sec = re.search(r'const EVENT_LAPS_DATA\s*=\s*\{', html_content)
                        if m_sec:
                            pos = m_sec.end()
                            html_content = html_content[:pos] + f'\n    "{short}": ' + sec_json + ',' + html_content[pos:]
                            updated = True
                            print(f"  ✓ Inseriti Settori Moto3 {short} ({len(sec_data)} piloti)!")

                        lap_chart = compute_lap_chart_from_sectors(sec_data, win_laps)
                        if lap_chart and lap_chart.get('riders'):
                            lap_json = json.dumps(lap_chart, separators=(',', ':'))
                            m_lc = re.search(r'"RAC":\s*\{', html_content)
                            if m_lc:
                                pos = m_lc.end()
                                html_content = html_content[:pos] + f'\n        "{short}": ' + lap_json + ',' + html_content[pos:]
                                updated = True
                                print(f"  ✓ Inserito LapChart Moto3 {short}!")

    if updated:
        if len(html_content) < orig_len * 0.95:
            raise RuntimeError(f"ABORT: html_content shrunk suspiciously from {orig_len} to {len(html_content)}")
        for req_tag in ("const SESSION_WEATHER_DATA =", "const STATIC_EVENT_DATA =", "const EVENT_LAP_CHARTS_DATA =", "const EVENT_LAPS_DATA =", "// END_STATIC_EVENT_DATA"):
            if req_tag not in html_content:
                raise RuntimeError(f"ABORT: Missing required section '{req_tag}' in js/moto3_event_data.js")

        with open(event_moto3_path, "w", encoding="utf-8") as f:
            f.write(html_content)
        print("\n✓ js/moto3_event_data.js aggiornato e validato con successo!")
    else:
        print("\nNessun nuovo dato da aggiornare in js/moto3_event_data.js.")


if __name__ == '__main__':
    main()
    update_moto2()
    update_moto3()
