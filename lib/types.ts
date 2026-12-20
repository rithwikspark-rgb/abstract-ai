import type { z } from 'zod';
import type {
  widgetSchema,
  estimateSchema,
  profileSchema,
  memorySchema,
  comparisonSchema,
} from './validation';
export type Widget = z.infer<typeof widgetSchema>;
export type Estimate = z.infer<typeof estimateSchema>;
export type Comparison = z.infer<typeof comparisonSchema>;
export type Profile = z.infer<typeof profileSchema>;
export type Memory = z.infer<typeof memorySchema> & { id: string; updated_at: string };
export type Mode = 'personal' | 'general' | 'temporary';
export type Session = {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
};
export type Source = { title: string; url: string };
export type AttachmentMeta = { name: string; type: string; size: number };
export type Attachment = AttachmentMeta & { data: string };
export type Turn = { role: 'user' | 'assistant'; content: string };
export type Message = Turn & {
  id: string;
  created_at?: string;
  sources?: Source[];
  followups?: string[];
  widgets_payload?: Widget[];
  attachments_meta?: AttachmentMeta[];
  personalized_used?: boolean;
  web_search_used?: boolean;
  grounding_entry?: string;
  model?: string;
  updated?: boolean;
  warning?: string;
  interrupted?: boolean;
};
export type SavedTool = { id: string; created_at: string; label: string; payload: Widget };
export type Page<T> = { items: T[]; cursor: string | null };
export type ToolProps = { temporary: boolean; onSave: (widget: Widget) => Promise<void> };
