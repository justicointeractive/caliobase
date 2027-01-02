import {
  CaliobaseEntity,
  ObjectStorageObject,
  PrimaryGeneratedPrefixedNanoIdColumn,
} from '@caliobase/caliobase';
import type { OutputData } from '@editorjs/editorjs';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  Allow,
  IsBoolean,
  IsMilitaryTime,
  IsObject,
  IsOptional,
  IsString,
  Length,
} from 'class-validator';
import { Column, ManyToOne, VersionColumn } from 'typeorm';
import { Image } from './image.entity';
import { Topic } from './topic.entity';

@CaliobaseEntity({
  controller: {
    name: 'example',
  },
  accessPolicy: [
    { effect: 'allow', action: '*', users: { role: 'writer' } },
    { effect: 'allow', action: ['get', 'list'] },
  ],
})
export class Example {
  @PrimaryGeneratedPrefixedNanoIdColumn('example')
  id!: string;

  /** Turns on the check for saves made from an older copy. */
  @VersionColumn({ default: 1 })
  version!: number;

  @Column()
  @IsString()
  @Length(3, 80)
  name!: string;

  @Column({ default: false })
  @IsBoolean()
  @IsOptional()
  @ApiPropertyOptional()
  isPublished?: boolean;

  @Column({ type: String, nullable: true })
  @IsMilitaryTime()
  @IsOptional()
  @ApiPropertyOptional({ type: String, nullable: true })
  startTime?: string | null;

  @ManyToOne(() => ObjectStorageObject, { eager: true })
  @Allow()
  @IsOptional()
  @ApiPropertyOptional()
  handout?: ObjectStorageObject;

  @Column({ nullable: true })
  @IsString()
  @IsOptional()
  @ApiPropertyOptional()
  imageId?: string;

  @Allow()
  @IsOptional()
  @ApiPropertyOptional()
  @ManyToOne(() => Image, { eager: true })
  image?: Image;

  @Allow()
  @IsOptional()
  @ApiPropertyOptional()
  @ManyToOne(() => Topic, { eager: true })
  topic?: Topic;

  @Column({ type: 'simple-json', nullable: true })
  @IsObject()
  @ApiPropertyOptional()
  blocks?: OutputData;
}
