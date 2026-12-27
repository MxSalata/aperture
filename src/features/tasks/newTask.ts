import type { Schemas } from '@/api/types';
import { toIrisDateTime } from '@/lib/format';

type Task = Schemas['Task'];

/** Sunday is 1 for IRIS. */
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
  (label, i) => ({ value: String(i + 1), label }),
);
export const WEEKS = [
  { value: '1', label: 'First' },
  { value: '2', label: 'Second' },
  { value: '3', label: 'Third' },
  { value: '4', label: 'Fourth' },
  { value: '5', label: 'Last' },
];

/**
 * The periods the form offers. "Run After" is not one: it needs the GUID of the other task, which
 * no answer of the API holds.
 */
export const PERIODS = [
  { value: 'Daily', label: 'Daily' },
  { value: 'Weekly', label: 'Weekly' },
  { value: 'Monthly', label: 'Monthly, on a date' },
  { value: 'Monthly Special', label: 'Monthly, on a weekday' },
  { value: 'On Demand', label: 'On demand' },
];

export const NEW_TASK = {
  Name: '',
  Description: '',
  TaskClass: '',
  NameSpace: 'USER',
  RunAsUser: '',
  TimePeriod: 'Daily',
  /** Weekly: the days, as IRIS numbers them. */
  days: ['2'] as string[],
  /** Monthly: 1 to 31, 31 the last day of the month. */
  date: 1 as number | string,
  /** Monthly on a weekday: which one of the month. */
  week: '1',
  weekday: '2',
  StartDate: '',
  DailyStartTime: '02:00:00',
  Settings: '{}',
};
export type NewTask = typeof NEW_TASK;

/** Tomorrow on the instance's clock: IRIS refuses a first run that is not in the future. */
export const tomorrow = () => toIrisDateTime(Date.now() + 86_400_000).slice(0, 10);

function timePeriodDay(v: NewTask): string {
  switch (v.TimePeriod) {
    case 'Weekly':
      return [...v.days].sort().join('');
    case 'Monthly':
      return String(v.date);
    case 'Monthly Special':
      return `${v.week}^${v.weekday}`;
    default:
      return '';
  }
}

/**
 * The body of POST /v2/task. IRIS requires every field of a task except Settings (400, ERROR
 * #40301 for each one missing), so what the form does not ask is sent with the default of the
 * class %SYS.Task.
 */
export function newTaskBody(v: NewTask): Task {
  return {
    Name: v.Name.trim(),
    Description: v.Description,
    TaskClass: v.TaskClass,
    NameSpace: v.NameSpace,
    // Empty: IRIS stores the user who creates the task.
    RunAsUser: v.RunAsUser.trim(),
    TimePeriod: v.TimePeriod as Task['TimePeriod'],
    TimePeriodEvery: '1',
    TimePeriodDay: timePeriodDay(v),
    StartDate: v.StartDate,
    EndDate: '',
    DailyFrequency: 'Once',
    DailyFrequencyTime: '' as Task['DailyFrequencyTime'],
    DailyIncrement: '' as unknown as Task['DailyIncrement'],
    DailyStartTime: v.DailyStartTime,
    DailyEndTime: '00:00:00',
    RunAfterGUID: '',
    Priority: 'Normal',
    IsBatch: false,
    MirrorStatus: 'Primary',
    RescheduleOnStart: false,
    SuspendOnError: false,
    SuspendTerminated: false,
    Expires: true,
    ExpiresDays: '' as unknown as Task['ExpiresDays'],
    ExpiresHours: '' as unknown as Task['ExpiresHours'],
    ExpiresMinutes: '' as unknown as Task['ExpiresMinutes'],
    EmailOutput: false,
    EmailOnCompletion: [],
    EmailOnError: [],
    EmailOnExpiration: [],
    OpenOutputFile: false,
    OutputDirectory: '',
    OutputFilename: '',
    OutputFileIsBinary: true,
    Settings: JSON.parse(v.Settings || '{}') as Task['Settings'],
  };
}
