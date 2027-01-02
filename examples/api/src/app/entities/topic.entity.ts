import {
  CaliobaseEntity,
  PrimaryGeneratedPrefixedNanoIdColumn,
  QueryProperty,
} from '@caliobase/caliobase';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';
import { Column } from 'typeorm';

@CaliobaseEntity({
  controller: { name: 'topic' },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'] },
  ],
})
export class Topic {
  @PrimaryGeneratedPrefixedNanoIdColumn('topic')
  id!: string;

  @Column()
  @IsString()
  @ApiProperty()
  @QueryProperty()
  name!: string;

  /** No two topics can have the same one. */
  @Column({ type: String, unique: true, nullable: true })
  @IsString()
  @IsOptional()
  @ApiPropertyOptional({ type: String, nullable: true })
  webAddress?: string | null;
}
