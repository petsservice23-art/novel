export function formatTimeAgo(dateInput: string | number | Date | undefined | null): string {
  if (!dateInput) return 'recently';

  const date = new Date(dateInput);
  if (isNaN(date.getTime())) return 'recently';

  const now = new Date();
  const diffMs = now.getTime() - date.getTime();

  // Future date guard
  if (diffMs < 0) return 'just now';

  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return 'just now';

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes === 1 ? '1 minute ago' : `${minutes} minutes ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 30) return `${days} days ago`;

  const months = Math.floor(days / 30.44); // avg days per month
  if (months < 12) return months === 1 ? '1 month ago' : `${months} months ago`;

  const years = Math.floor(days / 365.25); // account for leap years
  if (years < 1) return '11 months ago'; // edge case: 11-12 month gap
  return years === 1 ? '1 year ago' : `${years} years ago`;
}
