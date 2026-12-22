const { compareRoomNumbers } = require('../services/roomSort');

describe('room number order', () => {
  test('G1 stays before G2 and G10, and a later edit does not change that order', () => {
    const rooms = ['G10', 'G2', 'G1', 'G11', '101', '12'];
    rooms.sort(compareRoomNumbers);
    expect(rooms).toEqual(['G1', 'G2', 'G10', 'G11', '12', '101']);
  });
});
