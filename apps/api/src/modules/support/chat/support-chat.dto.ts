import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { SUPPORT_CHAT_MAX_CHARS, SUPPORT_CHAT_MAX_MESSAGES, type ChatRole, type SupportChatRequest } from '@dt/shared';

export class ChatMessageDto {
  @IsIn(['user', 'assistant']) role!: ChatRole;
  @IsString() @MinLength(1) @MaxLength(SUPPORT_CHAT_MAX_CHARS) content!: string;
}

export class SupportChatRequestDto implements SupportChatRequest {
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(SUPPORT_CHAT_MAX_MESSAGES) @ValidateNested({ each: true }) @Type(() => ChatMessageDto)
  messages!: ChatMessageDto[];
  @IsOptional() @IsString() @MaxLength(200) route?: string;
}
