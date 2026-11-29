from pathlib import Path
import sys
import time

body = sys.stdin.read()
if not Path(sys.argv[1]).exists():
    sys.exit(1)
time.sleep(0.7)
print("您好 fixture " + body.split()[-1])
