import Link from 'next/link';
import { cn } from '@/components/ui/cn';

export function LegalLinks({ className, newTab }: { className?: string; newTab?: boolean }) {
  const target = newTab ? { target: '_blank', rel: 'noopener' } : {};
  return (
    <p className={cn('text-xs text-ink-300', className)}>
      <Link href="/privacy" {...target} className="underline underline-offset-2 hover:text-ink-100">Privacy policy</Link>
      <span aria-hidden="true"> · </span>
      <Link href="/terms" {...target} className="underline underline-offset-2 hover:text-ink-100">Terms of service</Link>
    </p>
  );
}
