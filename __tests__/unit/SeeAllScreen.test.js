import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import SeeAllScreen from '../../src/screens/SeeAllScreen';
import ContinueWatching from '../../src/utils/continueWatching';

jest.mock('../../src/utils/continueWatching', () => ({
    getContinueList: jest.fn(),
    removeContinueItem: jest.fn(),
    saveContinuePosition: jest.fn(),
    clearContinueList: jest.fn(),
    CONTINUE_WATCHING_CHANGED_EVENT: 'adm:continue-watching-changed',
}));

jest.mock('../../src/context/ThemeContext', () => ({
    useTheme: () => ({
        theme: {
            colors: {
                background: '#000000',
                surface: '#111111',
                text: '#ffffff',
                textSecondary: '#aaaaaa',
                textTertiary: '#666666',
                primary: '#2563eb',
                cardBackground: '#1e1e1e',
                skeletonBase: '#222222',
                border: '#333333',
            },
        },
    }),
}));

jest.mock('../../src/context/DownloadContext', () => ({
    useDownloadApp: () => ({
        settings: { darkMode: true },
    }),
    useDownloadData: () => ({ downloads: [] }),
    useDownloads: () => ({
        settings: { darkMode: true },
    }),
}));

jest.setTimeout(15000);

describe('SeeAllScreen Unit Tests', () => {
    const mockNavigation = {
        navigate: jest.fn(),
        goBack: jest.fn(),
    };
    const mockRoute = {
        params: { title: 'Continue Watching' },
    };

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('renders empty state when there are no continue watching items', async () => {
        ContinueWatching.getContinueList.mockResolvedValue([]);

        const { getByText } = render(
            <SeeAllScreen navigation={mockNavigation} route={mockRoute} />
        );

        await waitFor(() => {
            expect(getByText('No Continue Watching items')).toBeTruthy();
            expect(getByText('Movies or series you start watching will show up here.')).toBeTruthy();
        });
    });

    it('renders continue watching cards when items exist', async () => {
        const mockItems = [
            {
                id: 'tt1234567:1:1',
                url: 'https://example.com/video1.mp4',
                title: 'Test Series S1E1',
                poster: 'https://example.com/poster1.jpg',
                position: 120,
                duration: 2400,
            },
            {
                id: 'tt7654321',
                url: 'https://example.com/movie1.mp4',
                title: 'Test Movie',
                poster: 'https://example.com/poster2.jpg',
                position: 500,
                duration: 6000,
            },
        ];
        ContinueWatching.getContinueList.mockResolvedValue(mockItems);

        const { getByText } = render(
            <SeeAllScreen navigation={mockNavigation} route={mockRoute} />
        );

        await waitFor(() => {
            expect(getByText('Test Series S1E1')).toBeTruthy();
            expect(getByText('Test Movie')).toBeTruthy();
        });
    });

    it('navigates to PlayerScreen when item card is tapped', async () => {
        const mockItems = [
            {
                id: 'tt1234567',
                url: 'https://example.com/video.mp4',
                title: 'Sample Video',
                poster: 'https://example.com/poster.jpg',
                position: 60,
                duration: 1200,
            },
        ];
        ContinueWatching.getContinueList.mockResolvedValue(mockItems);

        const { getByText } = render(
            <SeeAllScreen navigation={mockNavigation} route={mockRoute} />
        );

        await waitFor(() => {
            expect(getByText('Sample Video')).toBeTruthy();
        });

        fireEvent.press(getByText('Sample Video'));

        expect(mockNavigation.navigate).toHaveBeenCalledWith('Player', expect.objectContaining({
            url: 'https://example.com/video.mp4',
            title: 'Sample Video',
            startTime: 60,
            id: 'tt1234567',
        }));
    });
});
