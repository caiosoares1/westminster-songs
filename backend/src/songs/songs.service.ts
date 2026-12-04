import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { BulkCreateSongsDto } from './dto/bulk-create-songs.dto';
import { CreateSongDto } from './dto/create-song.dto';
import { SongStructureDto } from './dto/song-structure.dto';
import { UpdateSongDto } from './dto/update-song.dto';
import type { HymnalEntry } from './hymnal/hymnal-layout';
import { readHymnalPdf } from './hymnal/pdf-hymnal';

/** Validated DTO instance -> plain JSON value for the Json column. */
function toJson(structure: SongStructureDto): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(structure)) as Prisma.InputJsonValue;
}

const titleKey = (title: string) =>
  title.trim().replace(/\s+/g, ' ').toLocaleLowerCase('pt-BR');

@Injectable()
export class SongsService {
  constructor(private prisma: PrismaService) {}

  /** A PDF is read one at a time: a long hymnal takes a good share of memory. */
  private readingPdf = false;

  /**
   * Splits a hymnal PDF (with selectable text) into one chord sheet per
   * hymn. Nothing is saved: the app converts and shows them for review.
   */
  async readHymnalPdf(file: Buffer): Promise<{ hymns: HymnalEntry[] }> {
    if (file.subarray(0, 5).toString('latin1') !== '%PDF-') {
      throw new BadRequestException('O arquivo enviado não é um PDF.');
    }
    if (this.readingPdf) {
      throw new ServiceUnavailableException(
        'Outro PDF está sendo lido agora. Tente de novo em um minuto.',
      );
    }
    this.readingPdf = true;
    try {
      const hymns = await readHymnalPdf(new Uint8Array(file));
      if (hymns.length === 0) {
        throw new BadRequestException(
          'Nenhum hino encontrado. O PDF precisa ter texto selecionável e cabeçalhos como "120 DEPENDÊNCIA. G 3/4".',
        );
      }
      return { hymns };
    } catch (error) {
      if (error instanceof BadRequestException) throw error;
      throw new BadRequestException('Não foi possível ler este PDF.');
    } finally {
      this.readingPdf = false;
    }
  }

  /** Creates many songs at once; titles that already exist are skipped. */
  async createMany(dto: BulkCreateSongsDto) {
    const skipExisting = dto.skipExisting ?? true;
    const existing = new Set<string>();
    if (skipExisting) {
      const titles = dto.songs.map((song) => song.title.trim());
      const found = await this.prisma.song.findMany({
        where: { title: { in: titles, mode: 'insensitive' } },
        select: { title: true },
      });
      found.forEach((song) => existing.add(titleKey(song.title)));
    }

    const skipped: string[] = [];
    const songs: (CreateSongDto & { id: string })[] = [];
    for (const song of dto.songs) {
      const key = titleKey(song.title);
      if (existing.has(key)) {
        skipped.push(song.title);
        continue;
      }
      if (skipExisting) existing.add(key); // same title twice in the batch
      songs.push({ ...song, id: randomUUID() });
    }

    if (songs.length > 0) {
      await this.prisma.$transaction([
        this.prisma.song.createMany({
          data: songs.map((song) => ({
            id: song.id,
            title: song.title,
            originalKey: song.originalKey,
            author: song.author,
            category: song.category ?? null,
          })),
        }),
        this.prisma.songVersion.createMany({
          data: songs.map((song) => ({
            songId: song.id,
            structureJson: toJson(song.structureJson),
          })),
        }),
      ]);
    }

    return { created: songs.length, skipped };
  }

  async create(dto: CreateSongDto) {
    return this.prisma.$transaction(async (tx) => {
      const song = await tx.song.create({
        data: {
          title: dto.title,
          originalKey: dto.originalKey,
          author: dto.author,
          category: dto.category ?? null,
        },
      });

      await tx.songVersion.create({
        data: {
          songId: song.id,
          structureJson: toJson(dto.structureJson),
        },
      });

      return tx.song.findUnique({
        where: { id: song.id },
        include: {
          versions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });
    });
  }

  async findAll() {
    return this.prisma.song.findMany({
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: string) {
    const song = await this.prisma.song.findUnique({
      where: { id },
      include: {
        versions: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!song) {
      throw new NotFoundException(`Song with ID "${id}" not found`);
    }

    return song;
  }

  async update(id: string, dto: UpdateSongDto) {
    const song = await this.prisma.song.findUnique({ where: { id } });

    if (!song) {
      throw new NotFoundException(`Song with ID "${id}" not found`);
    }

    const { structureJson, ...songData } = dto;

    return this.prisma.$transaction(async (tx) => {
      if (Object.keys(songData).length > 0) {
        await tx.song.update({
          where: { id },
          data: songData,
        });
      }

      if (structureJson) {
        await tx.songVersion.create({
          data: {
            songId: id,
            structureJson: toJson(structureJson),
          },
        });
      }

      return tx.song.findUnique({
        where: { id },
        include: {
          versions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });
    });
  }

  async remove(id: string) {
    const song = await this.prisma.song.findUnique({ where: { id } });

    if (!song) {
      throw new NotFoundException(`Song with ID "${id}" not found`);
    }

    return this.prisma.song.delete({ where: { id } });
  }
}
