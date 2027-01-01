import {
  CaliobaseEntity,
  PrimaryGeneratedPrefixedNanoIdColumn,
  QueryProperty,
} from '@caliobase/caliobase';
import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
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
}
