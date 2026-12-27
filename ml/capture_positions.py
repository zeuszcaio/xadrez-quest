"""List of the positions the capture screen dictates. Usage: python ml/capture_positions.py

Training: 6 layouts with the 32 pieces on random squares, so that each piece shows up in several
places. Test (phase 2 goal): 20 positions of one game, one move at a time.
"""
import json
import random
from pathlib import Path

SET = "PPPPPPPPNNBBRRQKppppppppnnbbrrqk"
# Opening of the Opera Game (Morphy, 1858), 19 moves: with the initial one, 20 positions.
GAME = ("e2e4 e7e5 g1f3 d7d6 d2d4 c8g4 d4e5 g4f3 d1f3 d6e5 f1c4 g8f6 f3b3 d8e7 b1c3 c7c6 "
        "c1g5 b7b5 c3b5").split()


def placement(board):
    rows = []
    for r in range(8):
        row, empty = "", 0
        for piece in board[r * 8:r * 8 + 8]:
            if piece:
                row += (str(empty) if empty else "") + piece
                empty = 0
            else:
                empty += 1
        rows.append(row + (str(empty) if empty else ""))
    return "/".join(rows)


def index(square):
    return (8 - int(square[1])) * 8 + "abcdefgh".index(square[0])


def arrangements(n=6, seed=1):
    """Picks squares so that each piece type repeats the same place as little as possible."""
    rng = random.Random(seed)
    used = {p: [] for p in set(SET)}
    for _ in range(n):
        board = [None] * 64
        for piece in sorted(SET, key=lambda p: (SET.count(p), rng.random())):
            free = [i for i in range(64) if not board[i]]

            def spread(i):
                return min((abs(i % 8 - j % 8) + abs(i // 8 - j // 8) for j in used[piece]), default=9)

            square = max(rng.sample(free, 10), key=spread)
            board[square] = piece
            used[piece].append(square)
        yield board


def positions():
    out = []
    for k, board in enumerate(arrangements()):
        out.append({"positionId": f"treino-{k + 1}", "split": "train", "light": "A" if k < 3 else "B",
                    "photos": 12, "move": None, "placement": placement(board)})
    start = "rnbqkbnrpppppppp" + "." * 32 + "PPPPPPPPRNBQKBNR"
    board = [None if c == "." else c for c in start]
    for k, move in enumerate([None] + GAME):
        if move:
            a, b = index(move[:2]), index(move[2:])
            assert board[a] and board[a].isupper() == (k % 2 == 1), move
            board[b], board[a] = board[a], None
        for light in "AB":
            out.append({"positionId": f"teste-{k + 1:02d}", "split": "test", "light": light,
                        "photos": 1, "move": move, "placement": placement(board)})
    return out


if __name__ == "__main__":
    path = Path(__file__).resolve().parents[1] / "src/model/capture-positions.json"
    path.write_text(json.dumps(positions(), indent=1) + "\n")
    print(path, sum(p["photos"] for p in positions()), "fotos")
