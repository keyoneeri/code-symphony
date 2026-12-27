export const EXAMPLES = [
  {
    name: 'FizzBuzz',
    note: 'One loop, three branches. The branches lean left and right.',
    code: `// The oldest interview song there is.
function fizzBuzz(limit) {
  const lines = [];

  for (let n = 1; n <= limit; n++) {
    if (n % 15 === 0) {
      lines.push("FizzBuzz");
    } else if (n % 5 === 0) {
      lines.push("Buzz");
    } else if (n % 3 === 0) {
      lines.push("Fizz");
    } else {
      lines.push(n);
    }
  }

  return lines;
}

fizzBuzz(100);
`,
  },
  {
    name: 'Fibonacci',
    note: 'Recursion: the function hears itself as an echo.',
    code: `def fibonacci(n, seen={}):
    # Every answer remembers the two before it.
    if n in seen:
        return seen[n]
    if n < 2:
        return n

    seen[n] = fibonacci(n - 1) + fibonacci(n - 2)
    return seen[n]


for step in range(4):
    print("step", step, fibonacci(step * 7))
`,
  },
  {
    name: 'Bubble sort',
    note: 'A loop inside a loop. The heartbeat doubles.',
    code: `#include <stdio.h>

void bubble_sort(int *a, int n) {
    for (int i = 0; i < n - 1; i++) {
        for (int j = 0; j < n - i - 1; j++) {
            if (a[j] > a[j + 1]) {
                int held = a[j];
                a[j] = a[j + 1];
                a[j + 1] = held;
            }
        }
    }
}

int main(void) {
    int notes[] = {7, 2, 9, 4, 1};
    bubble_sort(notes, 5);
    printf("in order at last");
    return 0;
}
`,
  },
  {
    name: 'Something is wrong',
    note: 'Four mistakes, and one of them drones on to the end.',
    code: `// Written at 3 a.m. Nobody reviewed it.
function lastRites(service) {
  const candles = = 13;
  const message = "it worked on my machine;

  if service.isDown {
    service.restart(candles;
  }

  return message;
}
`,
  },
  {
    name: 'Ghost story',
    note: 'No code at all, only words and indentation.',
    code: `The server had been switched off for a year.
  Every night at four it still sent a heartbeat.

  We checked the rack.
    We checked the cables.
      We checked the contract.

  On the last night the log had one new line:
    who keeps asking if I am alive
`,
  },
];
