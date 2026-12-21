DELETE FROM sheet_colors WHERE sheet_id IN (SELECT id FROM character_sheets WHERE name = '테스트 캐릭터 시트');
--> statement-breakpoint
DELETE FROM character_sheets WHERE name = '테스트 캐릭터 시트';
