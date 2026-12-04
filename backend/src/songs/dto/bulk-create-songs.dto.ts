import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { CreateSongDto } from './create-song.dto';

/** Most songs per request; the app sends a long hymnal in batches. */
export const BULK_MAX_SONGS = 50;

export class BulkCreateSongsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_MAX_SONGS)
  @ValidateNested({ each: true })
  @Type(() => CreateSongDto)
  songs: CreateSongDto[];

  /** Skip songs whose title already exists (default true), so a retry doesn't duplicate. */
  @IsOptional()
  @IsBoolean()
  skipExisting?: boolean;
}
