import ICAL from 'ical.js';

export const DEFAULT_TIMEZONE = 'Asia/Shanghai';
export function calendarError(code, status = 0) {
  const error = new Error(code);
  error.code = code;
  error.status = status;
  return error;
}
const fail = code => { throw calendarError(code); };
const validDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(value + 'T00:00:00Z').toISOString().slice(0,10) === value;
export function instant(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})?$/.test(value)) fail('invalid_datetime');
  if (!validDay(value.slice(0,10))) fail('invalid_datetime');
  const date = new Date(/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + '+08:00');
  if (!Number.isFinite(+date)) fail('invalid_datetime');
  return date.toISOString();
}
export function bounds(args = {}, now = Date.now()) {
  const today = new Intl.DateTimeFormat('en-CA',{timeZone:DEFAULT_TIMEZONE,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(now));
  const from = args.from || today;
  const start = from.length === 10 ? (validDay(from) ? instant(from+'T00:00:00') : fail('invalid_date')) : instant(from);
  const to = args.to;
  const end = !to ? new Date(Date.parse(start)+31*86400000).toISOString()
    : to.length === 10 ? (validDay(to) ? new Date(Date.parse(instant(to+'T00:00:00'))+86400000).toISOString() : fail('invalid_date')) : instant(to);
  if (end <= start) fail('invalid_date_range');
  return {start,end};
}
export function parseCalendar(data) {
  try {
    const component = new ICAL.Component(ICAL.parse(data));
    if (component.name !== 'vcalendar') fail('invalid_icalendar');
    return component;
  } catch { fail('invalid_icalendar'); }
}
const master = root => root.getAllSubcomponents('vevent').find(e=>!e.hasProperty('recurrence-id')) || fail('recurrence_instance_edit_unsupported');
function text(value, max = 16000) {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) fail('invalid_event_text');
  return value;
}
function setTime(component, name, value, allDay) {
  component.removeAllProperties(name);
  component.addPropertyWithValue(name, allDay ? ICAL.Time.fromDateString(value) : ICAL.Time.fromJSDate(new Date(instant(value)),true));
}
export function editCalendar(data, args, {uid, operation, create = false} = {}) {
  const root = create ? new ICAL.Component(['vcalendar',[],[]]) : parseCalendar(data);
  if (create) {
    root.addPropertyWithValue('version','2.0');root.addPropertyWithValue('prodid','-//Lumi//iCloud Calendar//ZH');
    const event = new ICAL.Component('vevent');event.addPropertyWithValue('uid',uid);root.addSubcomponent(event);
  }
  const event = master(root);
  if (create || args.title !== undefined) {
    if (!args.title?.trim()) fail('title_required');
    event.updatePropertyWithValue('summary',text(args.title,500));
  }
  for (const [key,property] of [['note','description'],['location','location']]) if (args[key] !== undefined) event.updatePropertyWithValue(property,text(args[key]));
  const priorStart=event.getFirstPropertyValue('dtstart'), priorEnd=event.getFirstPropertyValue('dtend');
  const allDay = args.all_day ?? priorStart?.isDate ?? false;
  let alarmMinutes=args.alarm_minutes;
  if (alarmMinutes===undefined && (args.starts_at!==undefined || args.all_day!==undefined) && event.getFirstPropertyValue('x-lumi-alarm-mode')==='relative-shanghai' && priorStart?.isDate) {
    const oldStart=Date.parse(instant(priorStart.toString()+'T00:00:00'));
    alarmMinutes=event.getAllSubcomponents('valarm').map(a=>a.getFirstPropertyValue('trigger')).filter(v=>v instanceof ICAL.Time).map(v=>(oldStart-Number(v.toJSDate()))/60000);
  }
  const start=args.starts_at ?? priorStart?.toString();
  const end=args.ends_at ?? priorEnd?.toString();
  if (create || args.starts_at !== undefined || args.ends_at !== undefined || args.all_day !== undefined) {
    if (!start) fail('starts_at_required');
    // Retaining an existing zoned value must preserve its absolute instant.
    const actualStart=args.starts_at ?? (allDay ? priorStart?.toString() : priorStart?.toJSDate().toISOString());
    const actualEnd=args.ends_at ?? (priorEnd ? (allDay ? priorEnd.toString() : priorEnd.toJSDate().toISOString()) : undefined);
    if (allDay && (!validDay(actualStart) || (actualEnd && !validDay(actualEnd)))) fail('all_day_requires_dates');
    const startMillis=Date.parse(allDay ? actualStart+'T00:00:00Z' : instant(actualStart));
    const effectiveEnd=actualEnd ?? (allDay ? new Date(startMillis+86400000).toISOString().slice(0,10) : new Date(startMillis+3600000).toISOString());
    const endMillis=Date.parse(allDay ? effectiveEnd+'T00:00:00Z' : instant(effectiveEnd));
    if (!(endMillis>startMillis)) fail('end_must_follow_start');
    event.removeAllProperties('duration');
    setTime(event,'dtstart',actualStart,allDay);setTime(event,'dtend',effectiveEnd,allDay);
  }
  if (create || args.busy !== undefined) event.updatePropertyWithValue('transp',args.busy === true ? 'OPAQUE' : 'TRANSPARENT');
  if (alarmMinutes !== undefined) {
    if (!Array.isArray(alarmMinutes) || alarmMinutes.length>5 || alarmMinutes.some(m=>!Number.isInteger(m)||m<0||m>525600)) fail('invalid_alarm_minutes');
    event.removeAllSubcomponents('valarm');
    event.removeAllProperties('x-lumi-alarm-mode');
    if(allDay)event.addPropertyWithValue('x-lumi-alarm-mode','relative-shanghai');
    for (const minutes of [...new Set(alarmMinutes)]) {
      const alarm=new ICAL.Component('valarm');alarm.addPropertyWithValue('action','DISPLAY');
      alarm.addPropertyWithValue('description','日历提醒');
      if (allDay) {
        const time=ICAL.Time.fromJSDate(new Date(Date.parse(instant(event.getFirstPropertyValue('dtstart').toString()+'T00:00:00'))-minutes*60000),true);
        const trigger=new ICAL.Property('trigger');trigger.resetType('date-time');trigger.setValue(time);alarm.addProperty(trigger);
      } else alarm.addPropertyWithValue('trigger',ICAL.Duration.fromSeconds(-minutes*60));
      event.addSubcomponent(alarm);
    }
  }
  event.updatePropertyWithValue('dtstamp',ICAL.Time.fromJSDate(new Date(),true));
  event.updatePropertyWithValue('last-modified',ICAL.Time.fromJSDate(new Date(),true));
  event.updatePropertyWithValue('sequence',Number(event.getFirstPropertyValue('sequence')||0)+(create?0:1));
  event.updatePropertyWithValue('x-lumi-operation',operation);
  return root.toString()+'\r\n';
}
function timeValue(time) {
  if (!time) return null;
  if (time.isDate) return time.toString();
  if (time.zone === ICAL.Timezone.localTimezone) return instant(time.toString());
  return time.toJSDate().toISOString();
}
export function calendarEvents(data) {
  const root=parseCalendar(data);
  return root.getAllSubcomponents('vevent').map(component=>{
    const event=new ICAL.Event(component);
    return {uid:event.uid,title:event.summary||'',note:event.description||'',location:event.location||'',
      starts_at:timeValue(event.startDate),ends_at:timeValue(event.endDate),all_day:event.startDate.isDate,
      busy:component.getFirstPropertyValue('transp')!=='TRANSPARENT',timezone:DEFAULT_TIMEZONE,
      recurring:event.isRecurring()||component.hasProperty('recurrence-id'),recurrence_id:component.getFirstPropertyValue('recurrence-id')?.toString()||null,
      alarm_minutes:component.getAllSubcomponents('valarm').map(a=>a.getFirstPropertyValue('trigger')).map(v=>{
        if(v instanceof ICAL.Duration)return -v.toSeconds()/60||0;
        if(v instanceof ICAL.Time) {const start=event.startDate.isDate?Date.parse(instant(event.startDate.toString()+'T00:00:00')):+event.startDate.toJSDate();return (start-Number(v.toJSDate()))/60000;}
        return null;
      }).filter(v=>v!==null),
      operation:component.getFirstPropertyValue('x-lumi-operation')||null};
  });
}
