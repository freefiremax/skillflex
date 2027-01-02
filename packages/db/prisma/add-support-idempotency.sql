ALTER TABLE public.support_messages ADD COLUMN IF NOT EXISTS "requestId" uuid;
CREATE UNIQUE INDEX IF NOT EXISTS "support_messages_userId_sender_requestId_key"
ON public.support_messages ("userId", sender, "requestId");
