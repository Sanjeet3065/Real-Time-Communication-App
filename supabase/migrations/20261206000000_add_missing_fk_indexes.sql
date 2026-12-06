-- CONNECTLY Foreign-Key & Operational Index Sync Migration
-- Aligns live Postgres indexes with supabase/schema.sql and resolves unindexed FK lints.

CREATE INDEX IF NOT EXISTS idx_meetings_host_id ON public.meetings(host_id);
CREATE INDEX IF NOT EXISTS idx_meeting_participants_meeting_id ON public.meeting_participants(meeting_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_meeting_id ON public.chat_messages(meeting_id);
CREATE INDEX IF NOT EXISTS idx_chat_messages_sender_id ON public.chat_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_shared_files_meeting_id ON public.shared_files(meeting_id);
CREATE INDEX IF NOT EXISTS idx_shared_files_uploader_id ON public.shared_files(uploader_id);
CREATE INDEX IF NOT EXISTS idx_whiteboard_ops_wb_id ON public.whiteboard_operations(whiteboard_id);
CREATE INDEX IF NOT EXISTS idx_whiteboard_operations_user_id ON public.whiteboard_operations(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_meeting_id ON public.scheduled_reminders(meeting_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_reminders_user_id ON public.scheduled_reminders(user_id);
CREATE INDEX IF NOT EXISTS idx_livekit_revocations_room ON public.livekit_revocation_events(room_name);
