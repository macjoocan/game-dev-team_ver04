"""Humanoid semantics without changing exported bone names."""
import re

SIDES = ("Left","Right")
LIMBS = {
    "Arm": ("arm","upperarm","uparm","jarm","juparm","bicep"),
    "ForeArm": ("forearm","lowerarm","loarm","jforearm"),
    "Hand": ("hand","wrist","jhand"),
    "UpLeg": ("upleg","upperleg","thigh"),
    "Leg": ("leg","lowerleg","calf","shin"),
    "Foot": ("foot","ankle"),
}
CORE = {
    "Hips": ("hips","pelvis","hip","cog","root"),
    "Spine": ("spine","spine0","spine00","spine01","abdomen","torso"),
    "Chest": ("upperchest","chest","spine03","spine3","spine02","spine2","spine1","spine01"),
    "Head": ("head","head01"),
}
REQUIRED = ["Hips","Spine"]+[s+k for s in SIDES for k in ("Arm","ForeArm","Hand","UpLeg","Leg")]


def token(name):
    name = name.lower().rsplit(':',1)[-1].rsplit('|',1)[-1]
    name = re.sub('[^a-z0-9]','',name)
    name = re.sub(r'^(?:mixamorig[0-9]*|bip[0-9]*|def|jbn|jbip|ccbase|bn|bone|b)(?=left|right|l|r|spine|hips|pelvis|head|chest|upperchest|arm|hand|foot)', '', name)
    for side in ('l','r'):
        lut={'arm'+side+'02':'arm','arm'+side+'03':'forearm','hand'+side+'base':'hand',
             'leg'+side+'01':'upleg','leg'+side+'02':'leg','foot'+side+'01':'foot'}
        if name in lut:
            return side+lut[name]
    return name


def resolve(names, overrides=None):
    names = set(names)
    aliases = dict(CORE)
    for side in SIDES:
        for role, options in LIMBS.items():
            aliases[side+role] = tuple(tag+key if prefix else key+tag
                                       for key in options for tag in (side.lower(),side[0].lower())
                                       for prefix in (True,False))
    result = dict(overrides or {})
    if set(result)-aliases.keys() or set(result.values())-names or len(set(result.values()))!=len(result):
        raise ValueError("Unknown or duplicate bone in mapping")
    ambiguous = {}
    for key, options in aliases.items():
        if key in result:
            continue
        candidates = [(options.index(token(n)),n) for n in names-set(result.values()) if token(n) in options]
        if candidates:
            matches=sorted(n for rank,n in candidates if rank==min(candidates)[0])
            if len(matches)==1:
                result[key]=matches[0]
            else:
                ambiguous[key]=matches
    return result,[key for key in REQUIRED if key not in result],ambiguous
