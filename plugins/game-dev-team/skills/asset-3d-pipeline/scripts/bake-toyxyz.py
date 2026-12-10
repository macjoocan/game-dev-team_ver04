"""Bake a pair of armatures in a prepared Blender scene with Toyxyz v0.4.38.

blender -b --factory-startup --python-exit-code 1 -P bake-toyxyz.py -- \
  scene.blend output.blend --addon /local/toyxyz --source Source --target Target \
  --actions Walk Run [--mapping mapping.json]

The optional JSON has source and target keys, each containing roles (role: bone),
spine (ordered bone names), and neck (ordered bone names). Without that file the
add-on builds its own mapping. The output retains the input scene and its clips.
"""
import argparse
import importlib.util
import json
from pathlib import Path
import sys

import bpy


def load_addon(directory):
    manifest = directory / "blender_manifest.toml"
    if not manifest.is_file():
        raise ValueError("Pass the local Toyxyz add-on package directory")
    spec = importlib.util.spec_from_file_location("toyxyz_probe_addon", directory / "__init__.py",
                                                  submodule_search_locations=[str(directory)])
    addon = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = addon
    spec.loader.exec_module(addon)
    if addon.bl_info.get("version") != (0, 4, 38):
        raise ValueError("This adapter was tested with Toyxyz v0.4.38")
    addon.register()
    return addon


def bind_action(rig, action, slot_identifier=None):
    selected = None
    if action and action.slots:
        if slot_identifier is not None:
            selected = next((slot for slot in action.slots if slot.identifier == slot_identifier), None)
            if selected is None:
                raise ValueError(f"No source slot {slot_identifier} on {action.name}")
        else:
            selected = next((slot for slot in action.slots if slot.identifier == "OB" + rig.name), None)
        if selected is None and len(action.slots) == 1 and action.slots[0].target_id_type == "OBJECT":
            selected = action.slots[0]
        if selected is None:
            raise ValueError(f"Select a source slot explicitly for {action.name}")
    anim = rig.animation_data_create()
    anim.use_nla = False
    anim.action = action
    if selected is not None:
        anim.action_slot = selected


def setup_pair(addon, source, target, maps=None):
    scene = bpy.context.scene
    settings = addon.actors.settings_for(scene)
    if settings is None:
        bpy.ops.toyxyz_retarget.actor_list(action="ADD")
        settings = addon.actors.settings_for(scene)
    for side, rig in (("source", source), ("target", target)):
        profile = getattr(settings, side)
        profile.rig = rig
        addon.mapping.build_mapping(profile)
        if maps:
            cfg = maps[side]
            for role, name in cfg["roles"].items():
                if role not in addon.mapping.ALL_FIXED_ROLES or (name and name not in rig.data.bones):
                    raise ValueError(f"Invalid {side} mapping: {role}={name}")
                setattr(profile, addon.mapping.role_property(role), name)
            addon.mapping.set_chains(profile, cfg["spine"], cfg["neck"])
        addon.mapping.mapped_names(profile)
    return settings


def bake_clip(addon, settings, action, output_name, strength=100., travel="SOURCE", slot=None):
    scene = bpy.context.scene
    if bpy.data.actions.get(output_name):
        raise ValueError(f"Output action already exists: {output_name}")
    rig = settings.source.rig
    bind_action(rig, action, slot)
    start, end = map(float, action.frame_range)
    if not start.is_integer() or not end.is_integer():
        raise ValueError("Toyxyz samples integer frame ranges; use a resampled action for fractional endpoints")
    scene.frame_set(int(start))
    settings.solver_strength = strength
    settings.travel = travel
    if bpy.ops.toyxyz_retarget.live() != {"FINISHED"}:
        raise RuntimeError(settings.status)
    try:
        result = bpy.ops.toyxyz_retarget.bake(action_name=output_name, frame_start=int(start),
                                               frame_end=int(end), step=1, interpolation="LINEAR")
        if result != {"FINISHED"}:
            raise RuntimeError(settings.status)
    finally:
        if addon.runtime.is_active():
            addon.runtime.stop()
    output = settings.target.rig.animation_data.action
    if output is None or output.name != output_name or not output.slots:
        raise RuntimeError("The target does not hold the requested baked action")
    return output


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("scene", type=Path)
    p.add_argument("output", type=Path)
    p.add_argument("--addon", type=Path, required=True)
    p.add_argument("--source", required=True)
    p.add_argument("--target", required=True)
    p.add_argument("--actions", nargs="+", required=True)
    p.add_argument("--mapping", type=Path)
    p.add_argument("--source-slot")
    p.add_argument("--strength", type=float, default=100.)
    p.add_argument("--travel", choices=("SOURCE", "PROPORTIONAL", "IN_PLACE"), default="SOURCE")
    args = p.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if args.output.suffix.lower() != ".blend" or args.output.exists() or args.scene.resolve() == args.output.resolve():
        p.error("Choose a new .blend file for the candidate")
    if not 0 <= args.strength <= 100 or args.source == args.target:
        p.error("Choose different armatures and a strength from 0 to 100")
    bpy.ops.wm.open_mainfile(filepath=str(args.scene.resolve()))
    addon = load_addon(args.addon.resolve())
    maps = json.loads(args.mapping.read_text(encoding="utf-8")) if args.mapping else None
    src, dst = (bpy.data.objects[name] for name in (args.source, args.target))
    if src.type != "ARMATURE" or dst.type != "ARMATURE":
        p.error("Both objects must be armatures")
    active = src.animation_data.action if src.animation_data else None
    active_slot = src.animation_data.action_slot.identifier if active and src.animation_data.action_slot else None
    nla = src.animation_data.use_nla if src.animation_data else False
    original_frame = bpy.context.scene.frame_current_final
    pair = setup_pair(addon, src, dst, maps)
    for name in args.actions:
        bake_clip(addon, pair, bpy.data.actions[name], "Toyxyz_" + name, args.strength,
                  args.travel, args.source_slot)
    bind_action(src, active, active_slot)
    src.animation_data.use_nla = nla
    whole = int(original_frame // 1)
    bpy.context.scene.frame_set(whole, subframe=original_frame - whole)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(args.output.resolve()), compress=True, copy=True)


if __name__ == "__main__":
    main()
