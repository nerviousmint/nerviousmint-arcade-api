import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minPlayers, maxPlayers } from './game.js';

test('player limits', () => {
    assert.equal(minPlayers, 3);
    assert.equal(maxPlayers, 6);
});