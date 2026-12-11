import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import type { SupportChatResponse } from '@dt/shared';
import { AuthOnly, CurrentUser, type AuthUser } from '../../../common/decorators';
import { SupportChatRequestDto } from './support-chat.dto';
import { SupportChatService } from './support-chat.service';

@Controller('support')
export class SupportChatController {
  constructor(private readonly chat: SupportChatService) {}

  /** Any logged-in user (incl. VIEWER). organizationId/userId come from the JWT only. */
  @AuthOnly()
  @Post('chat')
  @HttpCode(200)
  send(@CurrentUser() u: AuthUser, @Body() body: SupportChatRequestDto): Promise<SupportChatResponse> {
    return this.chat.chat(u.organizationId, u.userId, body);
  }
}
