<script setup lang="ts">
import type { Game } from '../games.js';
defineProps<{ game: Game }>();
</script>

<template>
  <svg
    viewBox="0 0 36 36"
    width="30"
    height="30"
    aria-hidden="true"
  >
    <g v-if="game === 'genshin'">
      <rect
        width="36"
        height="36"
        rx="10"
        fill="#295f59"
      />
      <circle
        cx="18"
        cy="18"
        r="11"
        fill="none"
        stroke="#dbca8b"
      />
      <path
        d="M18 2 22 14 34 18 22 22 18 34 14 22 2 18 14 14Z"
        fill="#f8e7ac"
      />
      <path
        d="m18 10 2.5 8-2.5 8-2.5-8Z"
        fill="#457972"
      />
      <circle
        cx="28"
        cy="7"
        r="1.8"
        fill="white"
      />
    </g>
    <g v-else>
      <rect
        width="36"
        height="36"
        rx="10"
        fill="#2c4b80"
      />
      <path
        d="m21 3 10 13-16 17L5 20Z"
        fill="#d8eeff"
      />
      <path
        d="m21 3-6 30L5 20Z"
        fill="#84b7ea"
      />
      <path
        d="m21 3 10 13-13 2Z"
        fill="#fff"
      />
      <path
        d="m21 9 5 7-11 11-5-7Z"
        fill="#31598c"
      />
      <path
        d="m21 9-6 18-5-7Z"
        fill="#568ccc"
      />
    </g>
  </svg>
</template>
