import { DynamicIcon } from 'lucide-react/dynamic';

export function Icon({ name, className = '' }) {
  return <DynamicIcon name={name} className={`lucide ${className}`.trim()} />;
}
