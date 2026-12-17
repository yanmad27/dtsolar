import { Column, Entity, Index } from 'typeorm';
import { TenantEntity } from '../../core/tenant.entity';

@Entity('files')
@Index('idx_files_org_entity', ['organizationId', 'module', 'entityType', 'entityId'])
@Index('idx_files_org_path', ['organizationId', 'relativePath'])
export class File extends TenantEntity {
  @Column({ type: 'varchar', length: 50 }) module: string;
  @Column({ type: 'varchar', length: 50 }) entityType: string;
  @Column({ type: 'bigint', nullable: true }) entityId: string | null;
  @Column({ type: 'varchar', length: 255 }) originalName: string;
  @Column({ type: 'varchar', length: 255 }) storedName: string;
  @Column({ type: 'varchar', length: 127 }) mimeType: string;
  @Column({ type: 'bigint' }) fileSize: string;
  @Column({ type: 'varchar', length: 500 }) relativePath: string;
  @Column({ type: 'bigint' }) uploadedBy: string;
}
