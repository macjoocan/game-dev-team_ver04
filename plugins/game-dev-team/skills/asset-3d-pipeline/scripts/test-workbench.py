"""Offline bone-resolution tests. No Blender install needed."""
import sys
from pathlib import Path
import unittest
sys.dont_write_bytecode=True
sys.path.insert(0,str(Path(__file__).resolve().parent/'courier_workbench'))
from skeleton import resolve, REQUIRED


class Mapping(unittest.TestCase):
    def test_mixamo(self):
        for prefix in ('mixamorig:', 'mixamorig', 'Rig|mixamorig1:'):
            names={k:prefix+k for k in REQUIRED}
            self.assertEqual(resolve(names.values()),(names,[],{}))

    def test_side_suffix(self):
        for left in ('L','R'):
            keys=['upper_arm.'+left,'forearm.'+left,'hand.'+left,'thigh.'+left,'shin.'+left]
            self.assertEqual(len(resolve(keys)[0]),5)
        self.assertEqual(resolve(['upperarm_l','lowerarm_l','hand_l'])[0]['LeftForeArm'],'lowerarm_l')

    def test_crew(self):
        names=['Root','bip_spine01','bip_spine02','bip_armL02','bip_armL03','bip_handL_base',
               'bip_legL01','bip_legL02','bip_handL_thumb01']
        roles=resolve(names)[0]
        self.assertEqual(roles['LeftHand'],'bip_handL_base')
        self.assertEqual(roles['LeftForeArm'],'bip_armL03')
        self.assertEqual(roles['LeftLeg'],'bip_legL02')

    def test_collision(self):
        left=['One:LeftHand','Two:LeftHand']
        roles,missing,amb=resolve(left)
        self.assertIn('LeftHand',missing)
        self.assertEqual(amb['LeftHand'],left)
        self.assertEqual(resolve(left,{'LeftHand':left[1]})[0]['LeftHand'],left[1])

    def test_invalid_override(self):
        with self.assertRaises(ValueError):
            resolve(['A'],{'RightArm':'A','LeftArm':'A'})
        with self.assertRaises(ValueError):
            resolve(['A'],{'LeftArm':'B'})


if __name__=='__main__':
    unittest.main()
