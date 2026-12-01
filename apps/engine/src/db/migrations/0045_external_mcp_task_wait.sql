ALTER TYPE "execution_status" ADD VALUE IF NOT EXISTS 'waiting_for_mcp_task' BEFORE 'running';
