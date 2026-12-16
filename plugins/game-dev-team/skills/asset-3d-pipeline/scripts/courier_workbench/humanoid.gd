extends SceneTree

func _initialize():
    call_deferred("check")

func check():
    var spec = JSON.parse_string(FileAccess.get_file_as_string("res://expected.json"))
    var scene = load("res://courier.glb").instantiate()
    root.add_child(scene)
    var rigs = scene.find_children("*", "Skeleton3D", true, false)
    var players = scene.find_children("*", "AnimationPlayer", true, false)
    var meshes = scene.find_children("*", "MeshInstance3D", true, false)
    if rigs.size()!=1 or meshes.size()<spec.meshes:
        quit(1)
        return
    var rig = rigs[0]
    var bound = 0
    for mesh in meshes:
        if mesh.skin!=null and mesh.get_node_or_null(mesh.skeleton)==rig:
            bound+=1
    print("SKELETON ",rig.get_bone_count()," MESHES ",meshes.size()," SKINS ",bound)
    if bound<spec.skinned or rig.get_bone_count()<spec.joints:
        quit(1)
        return
    var count = 0
    for player in players:
        for clip in player.get_animation_list():
            if clip=="RESET" and not spec.clips.has("RESET"):
                continue
            count+=1
            player.play(clip)
            var first = []
            var moving = false
            for frame in 31:
                player.seek(player.current_animation_length*frame/30.0,true)
                for bone in rig.get_bone_count():
                    var pose = rig.get_bone_global_pose(bone)
                    if not pose.is_finite():
                        quit(1)
                        return
                    if frame==0:
                        first.append(pose)
                    elif not pose.is_equal_approx(first[bone]):
                        moving=true
            print("CHECK ",clip," samples=31 moving=",moving)
    if count<spec.clips.size():
        quit(1)
        return
    print("PASS")
    quit()
