import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service';
import { SongsService } from './songs.service';

type Mocked<T> = { [K in keyof T]: jest.Mock };

function createPrismaMock() {
  const song: Mocked<{
    create: unknown;
    findUnique: unknown;
    findMany: unknown;
    update: unknown;
    delete: unknown;
    createMany: unknown;
  }> = {
    create: jest.fn(),
    createMany: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };
  const songVersion = { create: jest.fn(), createMany: jest.fn() };
  const tx = { song, songVersion };

  return {
    song,
    songVersion,
    $transaction: jest.fn(
      (arg: ((client: typeof tx) => unknown) | Promise<unknown>[]) =>
        Array.isArray(arg) ? Promise.all(arg) : arg(tx),
    ),
  };
}

describe('SongsService', () => {
  let service: SongsService;
  let prisma: ReturnType<typeof createPrismaMock>;

  const structureJson = { sections: [] };

  beforeEach(async () => {
    prisma = createPrismaMock();

    const module: TestingModule = await Test.createTestingModule({
      providers: [SongsService, { provide: PrismaService, useValue: prisma }],
    }).compile();

    service = module.get(SongsService);
  });

  it('creates a song with its first version', async () => {
    prisma.song.create.mockResolvedValue({ id: 'song-1' });
    prisma.song.findUnique.mockResolvedValue({ id: 'song-1', versions: [] });

    await service.create({
      title: 'Castelo Forte',
      originalKey: 'C',
      structureJson,
    });

    expect(prisma.song.create).toHaveBeenCalledWith({
      data: {
        title: 'Castelo Forte',
        originalKey: 'C',
        author: undefined,
        category: null,
      },
    });
    expect(prisma.songVersion.create).toHaveBeenCalledWith({
      data: { songId: 'song-1', structureJson },
    });
  });

  it('throws NotFoundException for an unknown song', async () => {
    prisma.song.findUnique.mockResolvedValue(null);

    await expect(service.findOne('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(
      service.update('missing', { title: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove('missing')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('adds a new version only when structureJson changes', async () => {
    prisma.song.findUnique.mockResolvedValue({ id: 'song-1' });

    await service.update('song-1', { title: 'Novo título' });
    expect(prisma.song.update).toHaveBeenCalledWith({
      where: { id: 'song-1' },
      data: { title: 'Novo título' },
    });
    expect(prisma.songVersion.create).not.toHaveBeenCalled();

    await service.update('song-1', { structureJson });
    expect(prisma.songVersion.create).toHaveBeenCalledWith({
      data: { songId: 'song-1', structureJson },
    });
  });

  describe('createMany', () => {
    const song = (title: string) => ({
      title,
      originalKey: 'G',
      category: 'hymn' as const,
      structureJson,
    });

    it('creates the new songs with their versions and skips existing titles', async () => {
      prisma.song.findMany.mockResolvedValue([{ title: '1 Doxologia' }]);

      const result = await service.createMany({
        songs: [
          song('1  doxologia'),
          song('2 Reverência'),
          song('2 REVERÊNCIA'),
        ],
      });

      expect(result).toEqual({
        created: 1,
        skipped: ['1  doxologia', '2 REVERÊNCIA'],
      });
      const songs = prisma.song.createMany.mock.calls[0][0].data;
      expect(songs).toEqual([
        expect.objectContaining({
          title: '2 Reverência',
          originalKey: 'G',
          category: 'hymn',
        }),
      ]);
      expect(prisma.songVersion.createMany).toHaveBeenCalledWith({
        data: [{ songId: songs[0].id, structureJson }],
      });
    });

    it('creates everything when skipExisting is false', async () => {
      const result = await service.createMany({
        songs: [song('A'), song('A')],
        skipExisting: false,
      });

      expect(prisma.song.findMany).not.toHaveBeenCalled();
      expect(result).toEqual({ created: 2, skipped: [] });
    });

    it('writes nothing when every title exists', async () => {
      prisma.song.findMany.mockResolvedValue([{ title: 'A' }]);

      await expect(service.createMany({ songs: [song('A')] })).resolves.toEqual(
        {
          created: 0,
          skipped: ['A'],
        },
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('refuses a file that is not a PDF', async () => {
    await expect(service.readHymnalPdf(Buffer.from('hello'))).rejects.toThrow(
      'não é um PDF',
    );
  });
});
