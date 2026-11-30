// Game data organized by category
const games = {
    geography: [
        {
            id: 1,
            title: "TimeGuessr",
            description: "Guess the year a historical photo was taken in this challenging time-based geography game.",
            image: "../../imagesGames/timeguessr.jpg",
            category: "geography",
            url: "https://timeguessr.com/"
        },
        {
            id: 2,
            title: "FlagPath",
            description: "Connect countries by their flags in this creative geography puzzle game.",
            image: "../../imagesGames/flagpath.png",
            category: "geography",
            url: "https://www.flagpath.xyz/"
        },
        {
            id: 3,
            title: "Flagle",
            description: "Guess the country by its flag in this daily flag guessing challenge.",
            image: "../../imagesGames/flagle.png",
            category: "geography",
            url: "https://flagle-game.com/"
        },
        {
            id: 4,
            title: "Globle",
            description: "Guess the mystery country each day with clues getting hotter or colder.",
            image: "../../imagesGames/globle.png",
            category: "geography",
            url: "https://globle-game.com/game"
        },
        {
            id: 5,
            title: "GeoGuessr Free",
            description: "The classic geography game where you guess your location based on Street View images.",
            image: "../../imagesGames/geoguessr.png",
            category: "geography",
            url: "https://www.geoguessr.com/"
        },
        {
            id: 6,
            title: "GeoGrid",
            description: "A geography puzzle game where you place countries correctly on a world map.",
            image: "../../imagesGames/geogrid.webp",
            category: "geography",
            url: "https://www.geogridgame.com/"
        },
        {
            id: 7,
            title: "Travle",
            description: "Guess the correct path between two countries",
            image: "../../imagesGames/travle.png",
            category: "geography",
            url: "https://travle.earth/"
        },
        {
            id: 40,
            title: "Worldle",
            description: "Guess the country on a world map in this daily geography challenge.",
            image: "../../imagesGames/worldle.png",
            category: "geography",
            url: "https://worldle.teuteuf.fr/"
        }
    ],
    general: [
        {
            id: 8,
            title: "Wordle",
            description: "The popular daily word guessing game where you have six tries to guess a five-letter word.",
            image: "../../imagesGames/wordle.webp",
            category: "general",
            url: "https://www.nytimes.com/games/wordle/index.html"
        },
        {
            id: 9,
            title: "Connections",
            description: "A word association game where you connect words to form groups of four.",
            image: "../../imagesGames/connections.webp",
            category: "general",
            url: "https://www.nytimes.com/games/connections"
        },
        {
            id: 10,
            title: "Gamedle",
            description: "Guess the video game from blurred screenshots that become clearer with each guess.",
            image: "../../imagesGames/gamedle.webp",
            category: "general",
            url: "https://www.gamedle.wtf/"
        },
        {
            id: 11,
            title: "Scrandle",
            description: "Guess which scran is superior",
            image: "../../imagesGames/scrandle.jpg",
            category: "general",
            url: "https://scrandle.com/"
        },
        {
            id: 12,
            title: "Higher or Lower : All Edition",
            description: "Guess if the next item is higher or lower in popularity based on Google search data",
            image: "../../imagesGames/higherorlower.png",
            category: "general",
            url: "https://www.higherorlowergame.com/"
        },
        {
            id: 13,
            title: "FoodGuessr",
            description: "Guess the origin of the food from the image and the ingredients.",
            image: "../../imagesGames/foodguessr.png",
            category: "general",
            url: "https://www.foodguessr.com/"
        },
        {
            id: 14,
            title: "Guess the age",
            description: "Guess the age of the person in the image",
            image: "../../imagesGames/ageguessr.jpg",
            category: "general",
            url: "https://guesstheage.org/play"
        },
        {
            id: 15,
            title: "Auction Game",
            description: "Guess the price of the art item from the image.",
            image: "../../imagesGames/auctiongame.png",
            category: "general",
            url: "https://neal.fun/auction-game/"
        },
        {
            id: 16,
            title: "Bandle (careful copyright)",
            description: "Guess the band's song from the instrumental music.",
            image: "../../imagesGames/bandle.png",
            category: "general",
            url: "https://bandle.app/"
        },
        {
            id: 42,
            title: "Size It Up",
            description: "Test your spatial awareness and estimation skills by sizing up different objects.",
            image: "../../imagesGames/sizeitup.png",
            category: "general",
            url: "https://sizeitup.games/"
        },
        {
            id: 43,
            title: "Clues by Sam",
            description: "Your goal is to figure out who is criminal and who is innocent based on the clues provided.",
            image: "../../imagesGames/cluesbysam.webp",
            category: "general",
            url: "https://cluesbysam.com/"
        },
        {
            id: 44,
            title: "krillion",
            description: "Seven questions a day, same for everyone. The goal is to dive as deep as possible, and rare answers sink you deeper. Obvious ones barely count. One in a krillion.",
            image: "../../imagesGames/krillion.webp",
            category: "general",
            url: "https://krillion.io/"
        },
        {
            id: 45,
            title: "Thingdle",
            description: "Guess the every-day object with a riddle to start with. You get 2 more hints along the way. Each guess reveals a wordle-like grid of object attributes. You have 6 guesses.",
            image: "../../imagesGames/thingdle.webp",
            category: "general",
            url: "https://thingdle.app/en/thingdle"
        },
        {
            id: 36,
            title: "CIRCLE",
            description: "CIRCLE",
            image: "../../imagesGames/perfect-circle.svg",
            category: "general",
            url: "https://neal.fun/perfect-circle/"
        },
        {
            id: 37,
            title: "NEAL.FUN",
            description: "GOATED SITE",
            image: "../../imagesGames/neal.png",
            category: "general",
            url: "https://neal.fun/"
        },
        {
            id: 17,
            title: "Tradle",
            description: "Guess the country from the trade data.",
            image: "../../imagesGames/tradle.webp",
            category: "general",
            url: "https://games.oec.world/en/tradle/"
        },
        {
            id: 18,
            title: "Catfishing",
            description: "Guess the Wikipedia article from its categories.",
            image: "../../imagesGames/catfishing.png",
            category: "general",
            url: "https://catfishing.net/"
        },
        {
            id: 19,
            title: "Housle",
            description: "Guess the price of the house from the image.",
            image: "../../imagesGames/housle.png",
            category: "general",
            url: "https://guessthe.house/"
        },
        {
            id: 20,
            title: "Moviedle",
            description: "Guess the movie from the super speed version of the film.",
            image: "../../imagesGames/moviedle.jpg",
            category: "general",
            url: "https://likewise.com/games/moviedle"
        },
        {
            id: 41,
            title: "dailytens",
            description: "Guess the top ten most popular for the given category for the day.",
            image: "../../imagesGames/dailytens.jpg",
            category: "general",
            url: "https://dailytens.com/"
        },
        {
            id: 21,
            title: "Framed",
            description: "Guess the movie from the frame.",
            image: "../../imagesGames/framed.png",
            category: "general",
            url: "https://framed.wtf/"
        },
        {
            id: 22,
            title: "Rankdle",
            description: "Guess the rank from the video.",
            image: "../../imagesGames/rankdle.jpg",
            category: "general",
            url: "https://rankdle.com/games/valorant-guess-the-rank"
        },
        {
            id: 23,
            title: "Quordle",
            description: "Guess four words at once in this challenging word guessing game.",
            image: "../../imagesGames/quordle.png",
            category: "general",
            url: "https://quordly.com/"
        },
        {
            id: 38,
            title: "Syllacrostic",
            description: "Daily word puzzle that challenges your vocabulary and critical thinking skills",
            image: "../../imagesGames/syllacrostic.png",
            category: "general",
            url: "https://syllacrostic.com/daily"
        },
        {
            id: 39,
            title: "Linkedin or Interpol",
            description: "Guess if the profile is from Linkedin or Interpol",
            image: "../../imagesGames/linkedin.webp",
            category: "general",
            url: "https://linkedin-or-interpol.com/"
        }
    ],
    pokemon: [
        {
            id: 24,
            title: "Pokedle",
            description: "Guess the Pokémon from its silhouette in this daily Pokémon guessing game.",
            image: "../../imagesGames/pokedle.webp",
            category: "pokemon",
            url: "https://pokedle.net/"
        },
        {
            id: 25,
            title: "Pokedoku",
            description: "A Pokémon-themed grid game combining elements of Sudoku and trivia.",
            image: "../../imagesGames/pokedoku.png",
            category: "pokemon",
            url: "https://pokedoku.com/"
        },
        {
            id: 26,
            title: "Dextrio",
            description: "Guess the Pokémon!",
            image: "../../imagesGames/dextrio.jpg",
            category: "pokemon",
            url: "https://dextrio.app/"
        },
        {
            id: 33,
            title: "Pokedle 2",
            description: "Like Wordle, but with Pokémon! Guess the Pokémon in 6 tries.",
            image: "../../imagesGames/pokedle2.png",
            category: "pokemon",
            url: "https://pokedle.app/en"
        }
    ],
    math: [
        {
            id: 27,
            title: "Nerdle",
            description: "A math-based word game where you guess the equation instead of a word.",
            image: "../../imagesGames/nerdle.png",
            category: "math",
            url: "https://nerdlegame.com/"
        },
        {
            id: 28,
            title: "Angle",
            description: "Guess the angle of the line in this daily angle guessing game.",
            image: "../../imagesGames/angle.svg",
            category: "math",
            url: "https://angle.wtf/"
        },
        {
            id: 29,
            title: "Higher or Lower: original Edition",
            description: "Guess if the next item is higher or lower in popularity based on Google search data",
            image: "../../imagesGames/higherorloweroriginal.png",
            category: "general",
            url: "https://www.higherlowergame.com/"
        },
        {
            id: 30,
            title: "Matiks",
            description: "A math game where you solve equations to progress through levels.",
            image: "../../imagesGames/matiks.png",
            category: "math",
            url: "https://www.matiks.in/"
        }
    ],
    streamer: [
        {
            id: 31,
            title: "Skribbl.io",
            description: "Multiplayer drawing and guessing game where chat can join the fun.",
            image: "../../imagesGames/skribble.png",
            category: "streamer",
            url: "https://skribbl.io/"
        },
        {
            id: 32,
            title: "Gartic Phone",
            description: "Telephone game meets drawing - hilarious results perfect for streaming.",
            image: "../../imagesGames/garticphone.jpg",
            category: "streamer",
            url: "https://garticphone.com/"
        },
        {
            id: 46,
            title: "Codenames",
            description: "A word association game where players try to guess the words based on clues given by their teammates.",
            image: "../../imagesGames/codenames.webp",
            category: "streamer",
            url: "https://codenames.game/room/create"
        },
        {
            id: 34,
            title: "Bomb Party",
            description: "A fast-paced word game where players must come up with words that fit a given category and start with a specific letter.",
            image: "../../imagesGames/bombparty.png",
            category: "streamer",
            url: "https://jklm.fun/"
        },
        {
            id: 35,
            title: "OpenGuessr",
            description: "A multiplayer geography game where players guess locations based on images, similar to GeoGuessr.",
            image: "../../imagesGames/openguessr.avif",
            category: "streamer",
            url: "https://openguessr.com/multiplayer"
        }
    ]
};

// DOM Elements
const favoritesGrid = document.getElementById('favorites-grid');
const geographyGrid = document.getElementById('geography-grid');
const generalGrid = document.getElementById('general-grid');
const pokemonGrid = document.getElementById('pokemon-grid');
const mathGrid = document.getElementById('math-grid');
const streamerGrid = document.getElementById('streamer-grid');
const searchInput = document.getElementById('search-input');
const searchBtn = document.getElementById('search-btn');
const navLinks = document.querySelectorAll('nav ul li a');

// Display games function
function displayGames(gamesArray, container, emptyMessage) {
    container.innerHTML = '';

    if (gamesArray.length === 0 && emptyMessage) {
        container.innerHTML = `<div class="empty-favorites">${emptyMessage}</div>`;
        return;
    }

    const favorites = JSON.parse(localStorage.getItem('favorites')) || [];

    gamesArray.forEach(game => {
        const gameCardWrapper = document.createElement('div');
        gameCardWrapper.className = 'game-card-wrapper';

        const isFav = favorites.includes(game.id);

        const gameCard = document.createElement('div');
        gameCard.className = 'game-card';
        gameCard.setAttribute('data-category', game.category);
        gameCard.setAttribute('data-title', game.title.toLowerCase());

        gameCard.innerHTML = `
            <img src="${game.image}" alt="${game.title}" class="game-card-img" loading="lazy">
            <div class="game-card-content">
                <h3 class="game-card-title">${game.title}</h3>
                <p class="game-card-description">${game.description}</p>
                <div class="game-card-footer">
                    <span class="game-card-category">${game.category}</span>
                    <button class="game-card-btn" type="button" data-url="${game.url}">Play Now</button>
                </div>
            </div>
        `;

        const favoriteStar = document.createElement('button');
        favoriteStar.type = 'button';
        favoriteStar.className = `game-card-star ${isFav ? 'favorited' : ''}`;
        favoriteStar.setAttribute('aria-label', isFav ? 'Remove from favorites' : 'Add to favorites');
        favoriteStar.innerHTML = isFav ? '★' : '☆';
        favoriteStar.dataset.gameId = game.id;
        favoriteStar.addEventListener('click', (e) => {
            e.stopPropagation();
            toggleFavorite(game.id);
        });

        gameCard.addEventListener('click', () => {
            window.open(game.url, '_blank');
        });

        gameCard.querySelector('.game-card-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            window.open(game.url, '_blank');
        });

        gameCardWrapper.appendChild(favoriteStar);
        gameCardWrapper.appendChild(gameCard);
        container.appendChild(gameCardWrapper);
    });
}

// Search games across all categories
function searchGames(query) {
    const existingSearch = document.getElementById('search-results-section');
    if (existingSearch) existingSearch.remove();

    const allSections = document.querySelectorAll('.game-section');

    if (!query.trim()) {
        allSections.forEach(sec => sec.style.display = '');
        return;
    }

    const searchTerm = query.toLowerCase().trim();
    const results = [];

    for (const category in games) {
        games[category].forEach(game => {
            if (game.title.toLowerCase().includes(searchTerm) ||
                game.description.toLowerCase().includes(searchTerm) ||
                game.category.toLowerCase().includes(searchTerm)) {
                results.push(game);
            }
        });
    }

    allSections.forEach(sec => sec.style.display = 'none');

    const searchResultsSection = document.createElement('section');
    searchResultsSection.id = 'search-results-section';
    searchResultsSection.className = 'game-section';
    searchResultsSection.innerHTML = `
        <div class="container">
            <div class="section-head">
                <span class="section-badge badge-ink">SEARCH</span>
                <h2 class="section-title">${results.length > 0 ? `Results for "${query}"` : 'No Results Found'}</h2>
                <p class="section-description">${results.length > 0 ? `${results.length} game(s) found` : 'Try a different keyword'}</p>
            </div>
            <div class="games-grid" id="search-results-grid"></div>
        </div>
    `;

    document.querySelector('main').insertBefore(searchResultsSection, document.querySelector('.game-section'));

    if (results.length > 0) {
        displayGames(results, document.getElementById('search-results-grid'));
    }
}

// Initialize the page
function init() {
    displayGames(games.geography, geographyGrid);
    displayGames(games.general, generalGrid);
    displayGames(games.pokemon, pokemonGrid);
    displayGames(games.math, mathGrid);
    displayGames(games.streamer, streamerGrid);
    displayFavorites();
    setupRandomGame();

    window.addEventListener('scroll', () => {
        let current = '';
        document.querySelectorAll('.game-section').forEach(section => {
            if (section.style.display === 'none') return;
            const sectionTop = section.offsetTop;
            if (window.scrollY >= (sectionTop - 130)) {
                current = section.getAttribute('id');
            }
        });

        navLinks.forEach(link => {
            link.classList.remove('active');
            if (link.getAttribute('href') === `#${current}`) {
                link.classList.add('active');
            }
        });
    });
}

document.addEventListener('DOMContentLoaded', init);

// Search events (live + button + enter)
if (searchBtn) {
    searchBtn.addEventListener('click', () => searchGames(searchInput.value));
}
if (searchInput) {
    searchInput.addEventListener('input', () => searchGames(searchInput.value));
    searchInput.addEventListener('keyup', (e) => {
        if (e.key === 'Enter') searchGames(searchInput.value);
    });
}

// Smooth scrolling for navigation
navLinks.forEach(link => {
    link.addEventListener('click', (e) => {
        e.preventDefault();
        if (searchInput && searchInput.value) {
            searchInput.value = '';
            searchGames('');
        }
        const targetId = link.getAttribute('href');
        const targetSection = document.querySelector(targetId);
        if (!targetSection) return;

        window.scrollTo({
            top: targetSection.offsetTop - 80,
            behavior: 'smooth'
        });

        navLinks.forEach(navLink => navLink.classList.remove('active'));
        link.classList.add('active');
    });
});

function toggleFavorite(gameId) {
    let favorites = JSON.parse(localStorage.getItem('favorites')) || [];
    const index = favorites.indexOf(gameId);

    if (index === -1) {
        favorites.push(gameId);
    } else {
        favorites.splice(index, 1);
    }

    localStorage.setItem('favorites', JSON.stringify(favorites));
    updateFavoriteStars();
    displayFavorites();
}

function updateFavoriteStars() {
    const favorites = JSON.parse(localStorage.getItem('favorites')) || [];
    document.querySelectorAll('.game-card-star').forEach(star => {
        const gameId = parseInt(star.dataset.gameId, 10);
        const isFavorited = favorites.includes(gameId);
        star.classList.toggle('favorited', isFavorited);
        star.innerHTML = isFavorited ? '★' : '☆';
    });
}

function displayFavorites() {
    const favorites = JSON.parse(localStorage.getItem('favorites')) || [];
    const favoriteGames = [];

    for (const category in games) {
        games[category].forEach(game => {
            if (favorites.includes(game.id)) {
                favoriteGames.push(game);
            }
        });
    }

    displayGames(
        favoriteGames,
        favoritesGrid,
        'Click the ☆ star on any game card to pin it here.'
    );
}

// Random game functionality
function setupRandomGame() {
    const randomCard = document.getElementById('random-game-card');
    if (!randomCard) return;
    const randomButton = randomCard.querySelector('.random-game-btn');

    const allGames = [];
    for (const category in games) {
        allGames.push(...games[category]);
    }

    function openRandomGame() {
        if (allGames.length === 0) return;
        const randomIndex = Math.floor(Math.random() * allGames.length);
        const randomGame = allGames[randomIndex];
        window.open(randomGame.url || 'https://www.geoguessr.com/', '_blank');
    }

    randomCard.addEventListener('click', (e) => {
        if (e.target === randomButton) return;
        openRandomGame();
    });

    randomButton.addEventListener('click', (e) => {
        e.stopPropagation();
        openRandomGame();
    });

    randomCard.addEventListener('mouseleave', () => {
        const diceGif = randomCard.querySelector('.dice-gif');
        if (!diceGif) return;
        const newGif = diceGif.cloneNode(true);
        diceGif.parentNode.replaceChild(newGif, diceGif);
    });
}

// Occhietti nella navbar che seguono il cursore
(function () {
    const eyesSvg = document.getElementById('nav-eyes');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!eyesSvg || reduceMotion) return;

    const pupils = eyesSvg.querySelectorAll('.pupil');
    const centers = [13, 31];

    window.addEventListener('mousemove', (e) => {
        const rect = eyesSvg.getBoundingClientRect();
        const eyeCenterX = rect.left + rect.width / 2;
        const eyeCenterY = rect.top + rect.height / 2;

        const dx = (e.clientX - eyeCenterX) / window.innerWidth;
        const dy = (e.clientY - eyeCenterY) / window.innerHeight;

        const offsetX = Math.max(-2.5, Math.min(2.5, dx * 7));
        const offsetY = Math.max(-3, Math.min(3, dy * 7));

        pupils.forEach((pupil, i) => {
            pupil.setAttribute('cx', (centers[i] + offsetX).toFixed(2));
            pupil.setAttribute('cy', (13 + offsetY).toFixed(2));
        });
    });
})();