extends SceneTree

func _initialize():
    call_deferred("probe")

func fail(message):
    push_error(message)
    quit(3)

func restore(player, skeleton, channels, clip, id):
    var original = player.get_animation(clip)
    var anim = Animation.new()
    anim.length = original.length
    anim.resource_name = clip
    var path = player.get_node(player.root_node).get_path_to(skeleton)
    for channel in channels:
        if skeleton.find_bone(channel.name) < 0:
            return false
        var rotation = channel.kind == "rotation"
        var track = anim.add_track(Animation.TYPE_ROTATION_3D if rotation else Animation.TYPE_POSITION_3D)
        anim.track_set_path(track, NodePath(str(path) + ":" + channel.name))
        for i in channel.times.size():
            var v = channel.values[i]
            if rotation:
                anim.rotation_track_insert_key(track,channel.times[i],Quaternion(v[0],v[1],v[2],v[3]).normalized())
            else:
                anim.position_track_insert_key(track,channel.times[i],Vector3(v[0],v[1],v[2]))
    var file = "res://" + id + ".res"
    if ResourceSaver.save(anim,file) != OK:
        return false
    var loaded = ResourceLoader.load(file,"Animation",ResourceLoader.CACHE_MODE_IGNORE)
    player.stop()
    var library = player.get_animation_library("")
    library.remove_animation(clip)
    return loaded != null and library.add_animation(clip,loaded) == OK

func probe():
    var input = JSON.parse_string(FileAccess.get_file_as_string("res://probe.json"))
    var result = {"version": Engine.get_version_info().string, "models": {}, "classes": {}}
    for c in ["TwoBoneIK3D", "BoneTwistDisperser3D", "BoneSpaceAdjuster3D", "RetargetModifier3D"]:
        result.classes[c] = ClassDB.class_exists(c)
    for id in input.ids:
        var asset = load("res://" + id + ".glb")
        if not asset:
            return fail("Cannot load " + id)
        var scene = asset.instantiate()
        root.add_child(scene)
        var sk = scene.find_children("*", "Skeleton3D", true, false)
        var ap = scene.find_children("*", "AnimationPlayer", true, false)
        if sk.size() != 1 or ap.size() != 1 or not ap[0].has_animation(input.clip):
            return fail("Missing or ambiguous skeleton, player or clip " + id)
        var skeleton = sk[0]
        var player = ap[0]
        var bones = {}
        for role in input.joints:
            var index = skeleton.find_bone(input.joints[role])
            if index < 0:
                return fail("Missing " + role)
            bones[role] = index
        var native = sample(player,skeleton,bones,input)
        if not restore(player,skeleton,input.channels[id],input.clip,id):
            return fail("Cannot write Godot Animation " + id)
        var exact = sample(player,skeleton,bones,input)
        result.models[id] = {"bones":skeleton.get_bone_count(), "length":player.current_animation_length, "samples":exact,"native":native}
        scene.free()
    var file = FileAccess.open("res://result.json", FileAccess.WRITE)
    file.store_string(JSON.stringify(result, "", true, true))
    file.close()
    quit()

func sample(player,skeleton,bones,input):
    player.play(input.clip)
    var samples = []
    for t in input.times:
        player.seek(t, true)
        var pose = {}
        for role in bones:
            var transform = skeleton.global_transform * skeleton.get_bone_global_pose(bones[role])
            if not transform.is_finite():
                return fail("Invalid transform")
            var p = transform.origin
            var q = transform.basis.orthonormalized().get_rotation_quaternion()
            pose[role] = [p.x,p.y,p.z,q.x,q.y,q.z,q.w]
        samples.append(pose)
    return samples
