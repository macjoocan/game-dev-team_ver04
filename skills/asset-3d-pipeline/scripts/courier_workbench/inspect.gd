extends SceneTree
func _initialize():
    call_deferred("check")

func check():
    for id in ["courier"]:
        var scene = load("res://" + id + ".glb").instantiate()
        root.add_child(scene)
        var sk = scene.find_children("*","Skeleton3D",true,false)[0]
        var ap = scene.find_children("*","AnimationPlayer",true,false)[0]
        var meshes = scene.find_children("*","MeshInstance3D",true,false)
        print("MODEL ",id," bones=",sk.get_bone_count()," clips=",ap.get_animation_list()," meshes=",meshes.size())
        if sk.find_bone("LeftHand")<0 or meshes.size()!=2 or sk.get_bone_count()!=54:
            quit(1)
            return
        for mesh in meshes:
            if mesh.skin==null or mesh.get_node(mesh.skeleton)!=sk:
                quit(1)
                return
        for clip in ["Idle","Walk","Run"]:
            if not ap.has_animation(clip):
                quit(1)
                return
            ap.play(clip)
            var max_delta=0.0
            var first=Vector3.ZERO
            for frame in 31:
                ap.seek(ap.current_animation_length*frame/31.0,true)
                for i in sk.get_bone_count():
                    if not sk.get_bone_global_pose(i).is_finite():
                        quit(1)
                        return
                var pt=sk.get_bone_global_pose(sk.find_bone("LeftHand")).origin
                if frame==0:
                    first=pt
                max_delta=max(max_delta,pt.distance_to(first))
            print("CHECK ",clip," hand motion m=",max_delta)
            if max_delta<0.001:
                quit(1)
                return
        scene.free()
    print("PASS")
    quit()
