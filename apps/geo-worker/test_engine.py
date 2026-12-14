import tempfile
import unittest
from pathlib import Path
import geopandas as gpd
from shapely.geometry import box
from src.grading.engine import run
from src.validators.script_checks import check_script_output

class Grading(unittest.TestCase):
    def test_vector(self):
        with tempfile.TemporaryDirectory() as td:
            p = str(Path(td)/'sample.geojson')
            gpd.GeoDataFrame({'name':['Park']}, geometry=[box(77,12,77.1,12.1)], crs=4326).to_file(p)
            checks=[{'type':'CRS','expect':4326},{'type':'FEATURE_COUNT','expect':1},
                    {'type':'GEOMETRY_VALID'},{'type':'IOU'},{'type':'HAUSDORFF'}]
            report=run({'checks':checks},{'OUTPUT_VECTOR':p},p)
            self.assertTrue(report['passed'],report['checks'])
            self.assertEqual(report['score'],report['max'])
            checks[0]['expect']=3857
            self.assertFalse(run({'checks':checks},{'OUTPUT_VECTOR':p},p)['passed'])

    def test_no_input(self):
        self.assertFalse(run({'checks':[{'type':'CRS','expect':4326}]},{},None)['passed'])
        self.assertFalse(run({'checks':[]},{},None)['passed'])

    def test_no_execution(self):
        self.assertEqual(check_script_output('untrusted.py',{})['status'],'MANUAL_REVIEW')
