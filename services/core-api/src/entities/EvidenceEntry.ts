/**
 * src/entities/EvidenceEntry.ts
 *
 * Post-incident journal — text, photo, audio, video.
 *
 * Security: content is AES-256-GCM encrypted at the APPLICATION layer
 * before insertion.  The DB stores only ciphertext; it never sees plaintext.
 *
 * encryptionIv:    base64-encoded 12-byte AES-GCM initialisation vector.
 * encryptionKeyId: key version reference for key rotation.
 * fileUrl:         Firebase Storage URL for media files (NULL for text).
 */

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  DeleteDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import type { User } from './User.js';
import type { TravelSession } from './TravelSession.js';

export type EvidenceType = 'text' | 'photo' | 'audio' | 'video';

@Entity('evidence_entries')
export class EvidenceEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne('User', (u: User) => u.evidenceEntries, { onDelete: 'CASCADE' })
  @JoinColumn()
  user: User;

  @Index()
  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne('TravelSession', (s: TravelSession) => s.evidenceEntries, {
    onDelete: 'SET NULL',
    nullable: true,
  })
  @JoinColumn()
  session: TravelSession | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  sessionId: string | null;

  @Column({ type: 'varchar', length: 10 })
  type: EvidenceType;

  /** Optional title for text entries */
  @Column({ type: 'varchar', length: 200, nullable: true })
  title: string | null;

  /** AES-256-GCM encrypted ciphertext (base64). NULL for media-only entries. */
  @Column({ type: 'text', nullable: true })
  content: string | null;

  /** base64-encoded 12-byte IV */
  @Column({ type: 'text', nullable: true })
  encryptionIv: string | null;

  /** base64-encoded AES-GCM authentication tag */
  @Column({ type: 'text', nullable: true })
  encryptionAuthTag: string | null;

  /** Key version identifier for key rotation */
  @Column({ type: 'text', nullable: true })
  encryptionKeyId: string | null;

  @Column({ type: 'text', nullable: true })
  fileUrl: string | null;

  @Column({ type: 'bigint', nullable: true })
  fileSizeBytes: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  mimeType: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;

  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}
