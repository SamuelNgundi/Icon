import { describe, expect, it } from 'vitest';
import { ICONS } from '../data/icons';
import type { Formation } from '../types';
import { buildSquad, generateTournament } from './playerAllocation';

function createTournament(participantCount = 4, formation: Formation = 'wide') {
  const participants = Array.from({ length: participantCount }, (_, index) => `Player ${index + 1}`);
  const formations = participants.map(() => formation);
  return generateTournament(participants, formations, ICONS);
}

function withSeededRandom<T>(seed: number, run: () => T): T {
  const originalRandom = Math.random;
  let state = seed >>> 0;
  Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };

  try {
    return run();
  } finally {
    Math.random = originalRandom;
  }
}

describe('player allocation rules', () => {
  it('assigns every player to an eligible primary or secondary position', () => {
    const tournament = createTournament();

    for (const squad of tournament.squads) {
      expect(squad.players).toHaveLength(10);
      for (const assignedPlayer of squad.players) {
        const databasePlayer = ICONS.find((player) => player.id === assignedPlayer.id);
        expect(databasePlayer).toBeDefined();
        expect(
          databasePlayer?.position === assignedPlayer.position ||
            databasePlayer?.secondary?.includes(assignedPlayer.position),
        ).toBe(true);
      }
    }
  });

  it('builds unique, position-eligible squads in the 4-2-1-2 formation', () => {
    withSeededRandom(4212, () => {
      const tournament = createTournament(6, 'double-pivot');
      const assignedIds = tournament.squads.flatMap((squad) => squad.players.map((player) => player.id));

      expect(new Set(assignedIds).size).toBe(assignedIds.length);
      for (const squad of tournament.squads) {
        expect(squad.players).toHaveLength(10);
        expect(squad.players.reduce<Record<string, number>>((counts, player) => {
          counts[player.position] = (counts[player.position] ?? 0) + 1;
          return counts;
        }, {})).toEqual({ GK: 1, CB: 2, LB: 1, RB: 1, CDM: 2, CAM: 1, ST: 2 });
        for (const assignedPlayer of squad.players) {
          const databasePlayer = ICONS.find((player) => player.id === assignedPlayer.id);
          expect(
            databasePlayer?.position === assignedPlayer.position ||
              databasePlayer?.secondary?.includes(assignedPlayer.position),
          ).toBe(true);
        }
      }
    });
  });

  it('prevents duplicate ICON IDs within and across squads', () => {
    const tournament = createTournament(6);
    const assignedIds = tournament.squads.flatMap((squad) => squad.players.map((player) => player.id));

    expect(assignedIds).toHaveLength(60);
    expect(new Set(assignedIds).size).toBe(assignedIds.length);
    for (const squad of tournament.squads) {
      expect(new Set(squad.players.map((player) => player.id)).size).toBe(10);
    }
  });

  it('never assigns Pelé and Ronaldo to the same squad', () => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      const tournament = createTournament(6);
      for (const squad of tournament.squads) {
        const ids = new Set(squad.players.map((player) => player.id));
        expect(ids.has('pele') && ids.has('ronaldo')).toBe(false);
      }
    }
  });

  it('redraws a squad without using ICONs held by other participants', () => {
    const tournament = createTournament();
    const participantIndex = 0;
    const unavailable = new Set(
      tournament.squads
        .filter((_, index) => index !== participantIndex)
        .flatMap((squad) => squad.players.map((player) => player.id)),
    );
    const ratingTotals = tournament.squads.map((squad, index) =>
      index === participantIndex ? 0 : squad.players.reduce((total, player) => total + player.rating, 0),
    );

    const { squad, used } = buildSquad(
      tournament.participants[participantIndex],
      unavailable,
      tournament.formations[participantIndex],
      ICONS,
      ratingTotals,
      participantIndex,
    );

    expect(squad.players).toHaveLength(10);
    expect(new Set(used).size).toBe(10);
    expect(used.some((id) => unavailable.has(id))).toBe(false);
    const ids = new Set(used);
    expect(ids.has('pele') && ids.has('ronaldo')).toBe(false);
  });

  it('uses lower-rated ICONs and keeps squad rating distributions broadly balanced', () => {
    const simulationCount = 500;
    let lowerRatedPicks = 0;

    withSeededRandom(20260226, () => {
      for (const participantCount of [4, 5, 6]) {
        const participantRatingTotals = Array.from({ length: participantCount }, () => 0);

        for (let attempt = 0; attempt < simulationCount; attempt += 1) {
          const tournament = createTournament(participantCount);
          const squadAverages = tournament.squads.map((squad, index) => {
            const squadTotal = squad.players.reduce((total, player) => {
              if (player.rating <= 86) lowerRatedPicks += 1;
              return total + player.rating;
            }, 0);
            participantRatingTotals[index] += squadTotal / squad.players.length;
            return squadTotal / squad.players.length;
          });

          expect(Math.max(...squadAverages) - Math.min(...squadAverages)).toBeLessThan(12);
        }

        const averageRatings = participantRatingTotals.map((total) => total / simulationCount);
        expect(Math.max(...averageRatings) - Math.min(...averageRatings)).toBeLessThan(1);
      }
    });

    expect(lowerRatedPicks).toBeGreaterThan(20);
  });
});
