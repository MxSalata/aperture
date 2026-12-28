import { notifications } from '@mantine/notifications';
import { describeError, SignedOutError } from './errors';

export function notifySuccess(message: string, title = 'Done') {
  notifications.show({ title, message, color: 'teal', autoClose: 4000 });
}

export function notifyInfo(message: string, title?: string) {
  notifications.show({ title, message, color: 'blue', autoClose: 5000 });
}

export function notifyError(error: unknown, title = 'Request failed') {
  // Cut off by the sign-out: that is no failure of the session on screen now.
  if (error instanceof SignedOutError) return;
  notifications.show({ title, message: describeError(error), color: 'red', autoClose: 8000 });
}
