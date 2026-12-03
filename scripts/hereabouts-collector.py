"""Host adapter: preserve upstream collector; use AMap district weather on this VPS.
Live/forecast cadence, stale-data policy and retries stay in upstream _weather_step.
"""
import sys,os,datetime
sys.path.insert(0,'/opt/hereabouts')
import collector

def amap_weather(adcode,key):
 def fetch(_lat,_lon,forecast=True):
  result=collector._amap_get('weather/weatherInfo',{'city':adcode,'extensions':'base'},key)
  rows=result.get('lives') or []
  if not rows or not rows[0].get('weather'):raise ValueError('weather_missing')
  row=rows[0]
  weather={'text':str(row['weather'])[:40],'temp':collector._num(row.get('temperature')),'humidity':collector._num(row.get('humidity')),'wind_dir':str(row.get('winddirection') or '')[:12],'wind_power':str(row.get('windpower') or '')[:12],'city':str(row.get('city') or '')[:24],'source':'amap'}
  try:weather['reported_at']=datetime.datetime.strptime(row['reporttime'],'%Y-%m-%d %H:%M:%S').replace(tzinfo=collector.zoneinfo.ZoneInfo('Asia/Shanghai')).timestamp()
  except (KeyError,TypeError,ValueError):pass
  if forecast:
   try:
    data=collector._amap_get('weather/weatherInfo',{'city':adcode,'extensions':'all'},key)
    forecasts=data.get('forecasts') or []
    weather['days']=[{'date':str(d.get('date',''))[:10],'day':str(d.get('dayweather',''))[:40],'night':str(d.get('nightweather',''))[:40],'high':collector._num(d.get('daytemp')),'low':collector._num(d.get('nighttemp'))} for d in (forecasts[0].get('casts') or [])[:4]] if forecasts else []
   except Exception:pass  # keep confirmed live weather; upstream carries an older forecast
  return weather
 return fetch

def install_adapter():
 original=collector._weather_step
 def weather_step(snapshot,now,primary):
  adcode=(snapshot.get('address') or {}).get('adcode')
  key=os.environ.get('AMAP_KEY','').strip()
  return original(snapshot,now,amap_weather(adcode,key) if adcode and key else primary)
 collector._weather_step=weather_step

if __name__=='__main__':
 install_adapter()
 sys.exit(collector.main())
