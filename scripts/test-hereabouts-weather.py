import importlib.util,sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'vendor/hereabouts'))
spec=importlib.util.spec_from_file_location('weather_adapter',Path(__file__).with_name('hereabouts-collector.py'))
adapter=importlib.util.module_from_spec(spec);spec.loader.exec_module(adapter)
c=adapter.collector
class WeatherTests(unittest.TestCase):
 def test_live_forecast_timezone_and_upstream_cadence(self):
  calls=[];old=c._amap_get
  def fake(endpoint,params,key):
   calls.append(params['extensions'])
   return {'lives':[{'weather':'晴','temperature':'17','humidity':'65','winddirection':'东北','windpower':'≤3','reporttime':'2026-12-03 20:00:00','city':'临安区'}]} if params['extensions']=='base' else {'forecasts':[{'casts':[{'date':'2026-12-03','dayweather':'晴','nightweather':'多云','daytemp':'18','nighttemp':'9'}]}]}
  c._amap_get=fake
  try:
   now=1796299200
   snap={'latitude':30,'longitude':120,'address':{'adcode':'330112','district':'临安区'}}
   provider=adapter.amap_weather('330112','fake-key')
   weather=c._weather_step(snap,now,provider)
   self.assertEqual(calls,['base','all']);self.assertEqual(weather['temp'],17);self.assertEqual(weather['days'][0]['low'],9)
   self.assertEqual(weather['reported_at'],now)
   snap['weather']=weather;c._weather_step(snap,now+60,provider);self.assertEqual(len(calls),2)
   c._weather_step(snap,now+1201,provider);self.assertEqual(calls,['base','all','base'])
  finally:c._amap_get=old
 def test_forecast_failure_keeps_live_and_old_forecast(self):
  old=c._amap_get
  def fake(endpoint,params,key):
   if params['extensions']=='all':raise TimeoutError()
   return {'lives':[{'weather':'多云','temperature':'12'}]}
  c._amap_get=fake
  try:self.assertEqual(adapter.amap_weather('330112','fake')(0,0)['text'],'多云')
  finally:c._amap_get=old
 def test_failure_is_not_fabricated(self):
  old=c._amap_get;c._amap_get=lambda *a:{}
  try:
   with self.assertRaises(ValueError):adapter.amap_weather('330112','fake')(0,0)
  finally:c._amap_get=old
if __name__=='__main__':unittest.main()
