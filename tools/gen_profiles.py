import colour, numpy as np, json, warnings
warnings.filterwarnings('ignore')
import sys
OUT = sys.argv[1] if len(sys.argv) > 1 else 'core/profiles.js'
N = 1024
v = np.linspace(0, 1, N)
REC709 = colour.RGB_COLOURSPACES['ITU-R BT.709']
def dec(name):
    if name == 'BMDGen5': return colour.models.oetf_inverse_BlackmagicFilmGeneration5(v)
    if name == 'DaVinciIntermediate': return colour.models.oetf_inverse_DaVinciIntermediate(v)
    return colour.log_decoding(v, function=name)
P = [
 ('slog3_sg3c','Sony S-Log3 / S-Gamut3.Cine','S-Log3','S-Gamut3.Cine'),
 ('slog3_sg3','Sony S-Log3 / S-Gamut3','S-Log3','S-Gamut3'),
 ('vlog','Panasonic V-Log / V-Gamut','V-Log','V-Gamut'),
 ('clog3','Canon C-Log3 / Cinema Gamut','Canon Log 3','Cinema Gamut'),
 ('clog2','Canon C-Log2 / Cinema Gamut','Canon Log 2','Cinema Gamut'),
 ('logc3','ARRI LogC3 / AWG3','ARRI LogC3','ARRI Wide Gamut 3'),
 ('logc4','ARRI LogC4 / AWG4','ARRI LogC4','ARRI Wide Gamut 4'),
 ('flog','Fujifilm F-Log / F-Gamut','F-Log','F-Gamut'),
 ('flog2','Fujifilm F-Log2 / F-Gamut','F-Log2','F-Gamut'),
 ('nlog','Nikon N-Log / N-Gamut','N-Log','N-Gamut'),
 ('applelog','Apple Log (iPhone)','Apple Log Profile','ITU-R BT.2020'),
 ('dlog','DJI D-Log / D-Gamut','D-Log','DJI D-Gamut'),
 ('bmdgen5','Blackmagic Film Gen 5 / BMD Wide Gamut','BMDGen5','Blackmagic Wide Gamut'),
 ('red','RED Log3G10 / REDWideGamutRGB','Log3G10','REDWideGamutRGB'),
 ('dwg','DaVinci Intermediate / DaVinci Wide Gamut','DaVinciIntermediate','DaVinci Wide Gamut'),
 # Internal: camera RAW decoded by LibRaw to linear Rec.709/sRGB primaries, stored as DaVinci Intermediate of (linear * RAW_SCALE)
 ('raw','Camera RAW','DaVinciIntermediate','ITU-R BT.709'),
]
RAW_SCALE = 16  # must match RAW_SCALE in core/lutrep-core.js
out = {}
for key,label,logname,gamut in P:
    t = dec(logname)
    if key == 'raw': t = t / RAW_SCALE
    assert np.all(np.isfinite(t)), key
    cs = colour.RGB_COLOURSPACES[gamut]
    M = colour.matrix_RGB_to_RGB(cs, REC709, chromatic_adaptation_transform='CAT02')
    g18 = float(colour.log_encoding(0.18, function=logname)) if logname not in ('BMDGen5','DaVinciIntermediate') else float(
        colour.models.oetf_BlackmagicFilmGeneration5(0.18) if logname=='BMDGen5' else colour.models.oetf_DaVinciIntermediate(0.18))
    if key == 'raw':
        g18 = float(colour.models.oetf_DaVinciIntermediate(0.18 * RAW_SCALE))
    out[key] = dict(label=label, grey=round(g18,5), m=[round(float(x),7) for x in M.flatten()],
                    t=[float(f'{x:.6g}') for x in t])
    if key == 'raw': out[key]['hidden'] = True
    print(f'{key:12s} grey18={g18:.4f}  lin@1.0={t[-1]:.2f}')
js = '/* Camera log decode tables (1024 pts, code value 0..1 -> scene linear) and gamut->Rec.709 matrices.\n   Generated from colour-science ' + colour.__version__ + '. */\n'
js += '(function(root){const P=' + json.dumps(out, separators=(',',':')) + ';\n'
js += "if(typeof module!=='undefined'&&module.exports)module.exports=P;if(root)root.LUTrepProfiles=P;})(typeof window!=='undefined'?window:(typeof globalThis!=='undefined'?globalThis:this));\n"
open(OUT,'w').write(js)
print(len(js)//1024,'KB')
